import type {Engine, EngineItem, EngineStatus} from '../core/engine';
import type {
  MusicServer,
  Player,
  PlayerPhase,
  PlayerState,
  QueueEntry,
  Settings,
  Song,
  StreamSource,
} from '../core/types';
import {
  append,
  emptyQueue,
  engineWindow,
  gainOf,
  inAlbumOrder,
  insertNext,
  joinOf,
  jumpToKey,
  pickSimilar,
  removeKey,
  shuffleQueue,
  songName,
  startQueue,
  step,
  unshuffleQueue,
} from './queue';
import type {Queue, Random} from './queue';
import {Reporter} from './reporter';
import {Saver} from './saved';
import type {Storage} from './saved';
import type {Ending, Taste} from './taste';

const POLL_MS = 250;
const POLL_PAUSED_MS = 1000;
const RESTART_AFTER_MS = 3000;
const SLEEP_AFTER_MS = 10 * 60_000;
const MAX_FAILURES = 5;
const MORE_WHEN_LEFT = 5;
const MORE_AT_A_TIME = 20;
/** How long the engine may take to show the effect of a command before its word counts again. */
const SETTLE_MS = 2000;
const STUCK = 'The Fire TV’s sound has stopped working. Restart the Fire TV to get it back.';

type Position = {positionMs: number; durationMs: number; bufferedMs: number};
export interface PlayerDeps {
  engine: Engine;
  storage: Storage;
  settings(): Pick<Settings, 'crossfadeSec' | 'evenVolume'>;
  onSettings(fn: () => void): void;
  /** Shows a short message that goes away by itself. */
  notify(message: string): void;
  random?: Random;
  taste?: Pick<Taste, 'heard' | 'rank' | 'use' | 'flush'>;
}
export interface PlayerController {
  player: Player;
  attachServer(server: MusicServer | null): void;
  /** Runs whenever the position may have moved, several times a second while playing. */
  onTick(fn: () => void): () => void;
  /** Play, pause and toggle as they arrive from the system instead of our own remote layer. */
  media: {play(): void; pause(): void; toggle(): void};
}

const blank: PlayerState = {
  phase: 'idle',
  message: '',
  queue: emptyQueue.entries,
  index: -1,
  context: null,
  shuffle: false,
  repeat: 'off',
  moreLikeThis: false,
};

const FINISHED = 'That was the last song. Press Play to hear it all again, or Back to pick something else.';

export function createPlayer(deps: PlayerDeps): PlayerController {
  const {engine} = deps;
  const listeners = new Set<() => void>();
  const tickers = new Set<() => void>();
  let state = blank;
  let q: Queue = emptyQueue;
  let server: MusicServer | null = null;

  /** The engine holds our list. False after a restore, a stop or the end of the queue. */
  let loaded = false;
  let sentKeys = new Set<string>();
  let sentItems = '';
  let sentOptions = '';
  let needSync = false;
  const sources = new Map<string, StreamSource>();

  // The engine answers later than we ask, so its old answers are ignored for a moment.
  let expected: {key: string; until: number} | null = null;
  let seeking: {to: number; until: number} | null = null;
  let intent: 'play' | 'pause' = 'pause';
  let intentUntil = 0;

  let place: Position & {at: number} = {positionMs: 0, durationMs: 0, bufferedMs: 0, at: 0};

  let timer: ReturnType<typeof setInterval> | null = null;
  let timerMs = 0;
  let lastTick = 0;
  let awake = false;
  let sleepTimer: ReturnType<typeof setTimeout> | null = null;

  const failedSeen = new Set<string>();
  let streak: string[] = [];
  let heardKey = '';

  const reporter = new Reporter(() => server, (song, playedMs, how) => deps.taste?.heard(song, playedMs, how));
  let reportKey = '';
  let lastPos = 0;
  /** How far the song last started or heard got, for when the server goes away in the middle of it. */
  let reached = {key: '', positionMs: 0};

  /** Changes whenever songs fetched for the old queue must not land in the new one. */
  let generation = 0;
  let fetching = false;
  let waitingForMore = false;
  let tried: {key: string; failed: boolean} | null = null;
  let toldNothingSimilar = false;
  const heard = new Set<string>();

  let mediaAt = -Infinity;
  let toggleAt = -Infinity;

  const saver = new Saver(deps.storage, () =>
    server && q.entries.length
      ? {
          saved: {
            ...q,
            serverId: server.profile.id,
            context: state.context,
            repeat: state.repeat,
            moreLikeThis: state.moreLikeThis,
          },
          positionMs: position().positionMs,
        }
      : null,
  );

  // ---------- State ----------
  function commit(patch: Partial<PlayerState> = {}): void {
    const next: PlayerState = {...state, ...patch, queue: q.entries, index: q.index, shuffle: q.original !== null};
    const changed = (Object.keys(next) as Array<keyof PlayerState>).some((k) => next[k] !== state[k]);
    if (changed) {
      if (next.queue !== state.queue || next.shuffle !== state.shuffle) {
        saver.queueChanged();
      } else if (next.index !== state.index) {
        saver.placeChanged();
      }
      state = next;
    }
    keepAwake();
    keepPolling();
    if (changed) {
      listeners.forEach((fn) => fn());
    }
    tickers.forEach((fn) => fn());
  }
  const current = (): QueueEntry | undefined => q.entries[q.index];
  const active = (phase: PlayerPhase) => phase === 'playing' || phase === 'loading' || phase === 'reconnecting';

  function keepAwake(): void {
    if (active(state.phase) || state.phase === 'idle') {
      if (sleepTimer) {
        clearTimeout(sleepTimer);
        sleepTimer = null;
      }
      setAwake(state.phase !== 'idle');
    } else if (awake && !sleepTimer) {
      sleepTimer = setTimeout(() => {
        sleepTimer = null;
        setAwake(false);
      }, SLEEP_AFTER_MS);
    }
  }
  function setAwake(on: boolean): void {
    if (awake !== on) {
      awake = on;
      engine.keepAwake(on);
    }
  }
  function keepPolling(): void {
    const ms = !loaded ? 0 : state.phase === 'paused' ? POLL_PAUSED_MS : POLL_MS;
    if (ms === timerMs) {
      return;
    }
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (timerMs === 0) {
      lastTick = Date.now();
    }
    timerMs = ms;
    if (ms) {
      timer = setInterval(tick, ms);
    }
  }
  function setPlace(positionMs: number, durationMs?: number, bufferedMs = 0): void {
    place = {positionMs, durationMs: durationMs || current()?.song.durationMs || 0, bufferedMs, at: Date.now()};
  }
  function position(): Position {
    // Never run far ahead of the engine: a stall must look like one.
    const moved = state.phase === 'playing' && !seeking ? Math.min(1000, Date.now() - place.at) : 0;
    const at = Math.max(0, place.positionMs + moved);
    return {
      positionMs: place.durationMs ? Math.min(at, place.durationMs) : at,
      durationMs: place.durationMs,
      bufferedMs: place.bufferedMs,
    };
  }

  // ---------- Handing songs to the engine ----------
  function sourceOf(entry: QueueEntry): StreamSource {
    let source = sources.get(entry.key);
    if (!source) {
      try {
        source = server!.stream(entry.song, (codec, container) =>
          engine.canPlay(codec, container, entry.song.channels),
        );
      } catch {
        // The engine reports an empty address as a song it cannot play, and that is skipped like any other.
        source = {url: '', codec: entry.song.codec, container: entry.song.container, converted: false};
      }
      sources.set(entry.key, source);
    }
    return source;
  }
  /** The engine has just learned it cannot play something: songs waiting in that format need the converted address. */
  function dropRefused(): void {
    sources.forEach((source, key) => {
      const entry = q.entries.find((e) => e.key === key);
      if (!source.converted && !engine.canPlay(source.codec, source.container, entry?.song.channels)) {
        sources.delete(key);
        needSync = true;
      }
    });
  }
  function buildItems(): {items: EngineItem[]; whole: boolean} {
    const {evenVolume} = deps.settings();
    const {positions, whole} = engineWindow(q.entries.length, q.index, state.repeat);
    const items = positions.map((at): EngineItem => {
      const entry = q.entries[at];
      const before = q.entries[at - 1] ?? (state.repeat === 'all' ? q.entries[q.entries.length - 1] : undefined);
      const shuffle = q.original !== null;
      const {url, headers, codec, container} = sourceOf(entry);
      return {
        key: entry.key,
        url,
        headers,
        codec,
        container,
        durationMs: entry.song.durationMs,
        gainDb: gainOf(entry.song, evenVolume, inAlbumOrder(entry.song, state.context, shuffle)),
        join: joinOf(before?.song, entry.song, state.context, shuffle),
      };
    });
    sentKeys = new Set(items.map((i) => i.key));
    sources.forEach((_, key) => {
      if (!sentKeys.has(key)) {
        sources.delete(key);
      }
    });
    return {items, whole};
  }
  function sendOptions(whole: boolean): void {
    // The engine would loop only the part it holds, so a long queue is looped by feeding it instead.
    const repeat = state.repeat === 'all' && !whole ? 'off' : state.repeat;
    const crossfadeMs = Math.max(0, deps.settings().crossfadeSec) * 1000;
    const options = `${repeat} ${crossfadeMs}`;
    if (options !== sentOptions) {
      sentOptions = options;
      engine.setOptions({crossfadeMs, repeat});
    }
  }
  function sync(): void {
    if (!loaded || !server) {
      return;
    }
    if (expected) {
      needSync = true;
      return;
    }
    needSync = false;
    const {items, whole} = buildItems();
    sendOptions(whole);
    const text = JSON.stringify(items);
    if (text !== sentItems) {
      sentItems = text;
      engine.update(items);
    }
  }
  function aim(key: string): void {
    const now = Date.now();
    expected = {key, until: now + SETTLE_MS};
    seeking = null;
    want('play');
  }
  function want(what: 'play' | 'pause'): void {
    intent = what;
    intentUntil = Date.now() + SETTLE_MS / 2;
  }
  function loadAt(index: number, positionMs: number): void {
    if (!server || !q.entries[index]) {
      return;
    }
    endReport();
    q = {...q, index};
    waitingForMore = false;
    needSync = false;
    failedSeen.clear();
    const {items, whole} = buildItems();
    sentItems = JSON.stringify(items);
    const key = q.entries[index].key;
    loaded = true;
    aim(key);
    setPlace(positionMs);
    reached = {key, positionMs};
    sendOptions(whole);
    engine.load(
      items,
      items.findIndex((i) => i.key === key),
      positionMs,
      true,
    );
    commit({phase: 'loading', message: ''});
    extend();
  }
  /** The person chose this song. */
  function moveTo(index: number): void {
    const entry = q.entries[index];
    streak = [];
    if (!loaded || state.phase === 'soundStuck' || !sentKeys.has(entry.key) || failedSeen.has(entry.key)) {
      loadAt(index, 0);
      return;
    }
    if (index === q.index) {
      seek(0);
      resume();
      return;
    }
    endReport();
    q = {...q, index};
    aim(entry.key);
    setPlace(0);
    needSync = true;
    engine.jump(entry.key);
    engine.play();
    commit({phase: 'loading', message: ''});
    extend();
  }
  /** Lets go of the engine but keeps the queue, ready to start at `index`. */
  function rest(phase: 'paused' | 'error', index: number, message = '', positionMs = 0): void {
    endReport();
    engine.stop();
    loaded = false;
    waitingForMore = false;
    expected = seeking = null;
    intent = 'pause';
    q = {...q, index};
    setPlace(positionMs);
    commit({phase, message});
    saver.placeChanged();
  }
  function atEnd(): void {
    const key = current()?.key;
    const canAsk = state.moreLikeThis && state.repeat === 'off' && server;
    if (canAsk && (fetching || tried?.key !== key || tried?.failed)) {
      endReport();
      engine.stop();
      loaded = false;
      expected = seeking = null;
      waitingForMore = true;
      commit({phase: 'loading'});
      extend(true);
      return;
    }
    rest('paused', 0, FINISHED);
  }

  // ---------- Listening to the engine ----------
  function tick(): void {
    const now = Date.now();
    const elapsed = now - lastTick;
    lastTick = now;
    const s = engine.status();
    if (expected) {
      const {key, until} = expected;
      const arrived = s.key === key || s.failed.some((f) => f.key === key);
      const opening = s.state === 'loading' || s.state === 'reconnecting';
      if (!arrived && (now < until || opening)) {
        if (now >= until && intent === 'play') {
          commit({phase: s.state === 'reconnecting' ? 'reconnecting' : 'loading'});
        }
        return;
      }
      expected = null;
    }
    if (noteFailures(s)) {
      return;
    }
    if (s.state === 'ended') {
      afterEnd(s, elapsed);
      return;
    }

    const at = s.key === current()?.key ? q.index : q.entries.findIndex((e) => e.key === s.key);
    if (at >= 0) {
      follow(s, at, now, elapsed);
      if (at !== q.index) {
        q = {...q, index: at};
        needSync = true;
      }
    }
    const phase = phaseOf(s, now);
    if (phase === 'paused') {
      reporter.pause();
    } else if (phase === 'playing') {
      saver.placeChanged();
    }
    if (needSync) {
      sync();
    }
    commit({phase, message: phase === 'soundStuck' ? STUCK : ''});
    extend();
  }

  function phaseOf(s: EngineStatus, now: number): PlayerPhase {
    if (s.state === 'stuck') {
      return 'soundStuck';
    }
    const sounding = s.state === 'playing' || s.state === 'loading' || s.state === 'reconnecting';
    if (intent === 'pause' && sounding && (now < intentUntil || s.state !== 'playing')) {
      return 'paused';
    }
    if (intent === 'play' && !sounding && now < intentUntil) {
      return state.phase;
    }
    // From here the engine decides: another app may have taken or given back the sound.
    intent = sounding ? 'play' : 'pause';
    return sounding ? (s.state as PlayerPhase) : 'paused';
  }

  /** Position, and what was really heard since the last look. */
  function follow(s: EngineStatus, at: number, now: number, elapsed: number): void {
    if (seeking && (Math.abs(s.positionMs - seeking.to) < 1500 || now > seeking.until)) {
      seeking = null;
      lastPos = s.positionMs;
    }
    if (seeking) {
      return;
    }
    const {song} = q.entries[at];
    if (s.state === 'playing') {
      if (s.key !== heardKey && s.positionMs > 0) {
        heardKey = s.key;
        streak = [];
      }
      if (reportKey === s.key) {
        const moved = s.positionMs - lastPos;
        const again = moved < -1000 && (state.repeat === 'one' || (state.repeat === 'all' && q.entries.length === 1));
        if (again) {
          finishSong(song, elapsed);
          beginSong(s.key, song, 0);
          reporter.heard(Math.min(s.positionMs, elapsed), s.positionMs);
        } else if (moved > 0) {
          reporter.heard(Math.min(moved, elapsed + 500), s.positionMs);
        }
      } else {
        const before = q.entries.findIndex((e) => e.key === reportKey);
        if (before >= 0) {
          let slept = elapsed - finishSong(q.entries[before].song, elapsed) - s.positionMs;
          for (let i = before + 1; i < at; i++) {
            const between = q.entries[i];
            // A little slack because crossfades overlap.
            if (!failedSeen.has(between.key) && slept > between.song.durationMs * 0.9) {
              slept -= between.song.durationMs;
              reporter.whole(between.song);
              remember(between.song);
            }
          }
          beginSong(s.key, song, 0);
          reporter.heard(Math.min(s.positionMs, elapsed), s.positionMs);
        } else {
          beginSong(s.key, song, s.positionMs);
        }
      }
      lastPos = s.positionMs;
      reached = {key: s.key, positionMs: lastPos};
    } else if (s.key !== heardKey) {
      heardKey = '';
    }
    const guess = position().positionMs;
    const drift = s.positionMs - guess;
    // Small differences are measuring noise; easing them in keeps the bar from twitching.
    const smooth = state.phase === 'playing' && s.state === 'playing' && at === q.index && Math.abs(drift) < 250;
    const durationMs = s.durationMs || song.durationMs;
    place = {positionMs: smooth ? guess + drift * 0.2 : s.positionMs, durationMs, bufferedMs: s.bufferedMs, at: now};
  }
  function beginSong(key: string, song: Song, positionMs: number): void {
    reportKey = key;
    remember(song);
    reporter.begin(song, positionMs);
  }
  /** The song ran to its end by itself; returns how much of `elapsed` it used. */
  function finishSong(song: Song, elapsed: number): number {
    const left = Math.min(elapsed, Math.max(0, song.durationMs - lastPos));
    reporter.heard(left, lastPos + left);
    reporter.end('finished');
    return left;
  }
  function endReport(how: Ending = 'other'): void {
    reporter.end(how);
    reportKey = '';
  }
  function remember(song: Song): void {
    heard.add(song.id).add(songName(song));
    if (heard.size > 10_000) {
      for (const old of heard) {
        heard.delete(old);
        if (heard.size <= 8000) {
          break;
        }
      }
    }
  }

  function afterEnd(s: EngineStatus, elapsed: number): void {
    // The engine may have gone round to the start of a repeating queue while we slept.
    const at = q.entries.findIndex((e) => e.key === s.key);
    const last = at < 0 ? q.index : at;
    const reported = q.entries.find((e) => e.key === reportKey);
    if (reported) {
      finishSong(reported.song, elapsed);
      reportKey = '';
    }
    q = {...q, index: last};
    let next = step(q, 1, state.repeat);
    for (let i = 0; next >= 0 && failedSeen.has(q.entries[next].key) && i < q.entries.length; i++) {
      next = step({...q, index: next}, 1, state.repeat);
    }
    if (next >= 0) {
      loadAt(next, 0);
    } else {
      q = {...q, index: q.entries.length - 1};
      atEnd();
    }
  }

  /** True when the failures changed what plays, so the rest of this look is out of date. */
  function noteFailures(s: EngineStatus): boolean {
    const keys = s.failed.map((f) => f.key);
    if (s.state === 'error') {
      keys.push(s.key || current()?.key || '');
    }
    const fresh = keys
      .filter((key, i) => !failedSeen.has(key) && keys.indexOf(key) === i)
      .map((key) => q.entries.find((e) => e.key === key))
      .filter((e): e is QueueEntry => !!e);
    fresh.forEach((e) => {
      failedSeen.add(e.key);
      streak.push(e.key);
    });
    if (fresh.length) {
      dropRefused();
    }

    const stillHearing = s.key === heardKey && s.state !== 'ended' && s.state !== 'error';
    const limit = Math.min(MAX_FAILURES, q.entries.length);
    if (streak.length >= limit && s.state !== 'playing' && !stillHearing) {
      const first = q.entries.findIndex((e) => e.key === streak[0]);
      const title = q.entries[Math.max(0, first)].song.title;
      const what =
        streak.length > 1
          ? `${streak.length} songs in a row would not play, so the music stopped.`
          : `“${title}” would not play.`;
      // Cut off in the middle: Play goes on from there once the server is back.
      const positionMs = reached.key === streak[0] ? reached.positionMs : 0;
      streak = [];
      const refused = s.failed.some((f) => /refused to send/.test(f.error));
      const advice = refused ? 'Sign in to your server again in Settings' : 'Check that your music server is on';
      rest('error', Math.max(0, first), `${what} ${advice}, then press Play.`, positionMs);
      return true;
    }
    if (fresh.length === 1) {
      deps.notify(`“${fresh[0].song.title}” would not play, so it was skipped.`);
    } else if (fresh.length) {
      deps.notify(`${fresh.length} songs would not play, so they were skipped.`);
    }
    if (s.state === 'error') {
      const failedAt = q.entries.findIndex((e) => e.key === s.key);
      q = {...q, index: failedAt < 0 ? q.index : failedAt};
      const next = step(q, 1, state.repeat);
      if (next >= 0) {
        loadAt(next, 0);
      } else {
        atEnd();
      }
      return true;
    }
    return false;
  }

  // ---------- More like this ----------
  function extend(retry = false): void {
    const entry = current();
    const from = server;
    if (!entry || !from || fetching || !state.moreLikeThis || state.repeat !== 'off') {
      return;
    }
    if (q.entries.length - 1 - q.index >= MORE_WHEN_LEFT || (tried?.key === entry.key && !retry)) {
      return;
    }
    const mine = generation;
    fetching = true;
    findMore(from, entry.song).then(({songs, genre, failed}) => {
      if (mine !== generation) {
        return;
      }
      fetching = false;
      const waited = waitingForMore;
      waitingForMore = false;
      tried = {key: entry.key, failed};
      if (!songs.length) {
        if (!failed && !toldNothingSimilar) {
          toldNothingSimilar = true;
          deps.notify('Your server has nothing more like this. The music stops after this list.');
        }
        if (waited) {
          if (failed) {
            deps.notify('Could not reach your server to find more songs.');
          }
          rest('paused', 0);
        }
        return;
      }
      if (genre && !toldNothingSimilar) {
        toldNothingSimilar = true;
        deps.notify(`Your server has no similar songs, so more ${genre} is coming up.`);
      }
      q = append(q, songs);
      if (waited) {
        // Shuffle may have put other songs after this one while we waited.
        loadAt(q.index + 1, 0);
      } else {
        commit();
        sync();
      }
    });
  }
  async function findMore(from: MusicServer, seed: Song): Promise<{songs: Song[]; genre?: string; failed: boolean}> {
    const choose = (found: Song[]) => {
      const known = new Set(heard);
      q.entries.forEach((e) => known.add(e.song.id).add(songName(e.song)));
      return pickSimilar(deps.taste?.rank(found) ?? found, known, q.entries[q.entries.length - 1]?.song, MORE_AT_A_TIME);
    };
    let failed = false;
    try {
      const songs = choose(await from.similar(seed, 50));
      if (songs.length) {
        return {songs, failed};
      }
    } catch (error) {
      failed = (error as {reason?: string}).reason !== 'unsupported';
    }
    const name = seed.genre;
    if (!name) {
      return {songs: [], failed};
    }
    try {
      const genres = await from.genres().catch(() => []);
      const genre = genres.find((g) => g.name.toLowerCase() === name.toLowerCase()) ?? {id: name, name};
      const page = await from.songs({genre, random: true, offset: 0, limit: 100});
      return {songs: choose(page.items), genre: name, failed};
    } catch {
      return {songs: [], failed: true};
    }
  }

  // ---------- What the person can do ----------
  function forgetFetch(): void {
    generation++;
    fetching = false;
    tried = null;
  }
  function play(songs: Song[], o: Parameters<Player['play']>[1]): void {
    if (!songs.length || !server) {
      return;
    }
    endReport();
    forgetFetch();
    streak = [];
    toldNothingSimilar = false;
    q = startQueue(songs, o, deps.random);
    const moreLikeThis = o.context.type === 'similar';
    // Repeat never reaches the end of the list, so nothing would be added. The latest choice wins.
    state = {...state, context: o.context, moreLikeThis, repeat: moreLikeThis ? 'off' : state.repeat};
    loadAt(q.index, 0);
  }
  function add(songs: Song[], how: typeof append): void {
    if (!songs.length) {
      return;
    }
    if (!q.entries.length) {
      play(songs, {context: {type: 'songs', name: 'Queue'}});
      return;
    }
    if (state.phase === 'paused' && state.message === FINISHED) {
      // The list is over, so Play goes on with what was just added.
      const first = q.entries.length;
      q = append(q, songs);
      rest('paused', first);
      return;
    }
    const waited = waitingForMore;
    const next = q.index + 1;
    q = how(q, songs);
    if (waited) {
      forgetFetch();
      loadAt(next, 0);
      return;
    }
    commit();
    sync();
  }
  function pause(): void {
    if (waitingForMore) {
      forgetFetch();
      rest('paused', 0);
      return;
    }
    if (!loaded || !active(state.phase)) {
      return;
    }
    const at = position();
    engine.pause();
    want('pause');
    setPlace(at.positionMs, at.durationMs, at.bufferedMs);
    reporter.pause();
    commit({phase: 'paused'});
    saver.flush();
  }
  function resume(): void {
    if (!current() || active(state.phase)) {
      return;
    }
    if (!loaded || state.phase === 'soundStuck') {
      streak = [];
      loadAt(q.index, position().positionMs);
      return;
    }
    engine.play();
    want('play');
    setPlace(place.positionMs, place.durationMs, place.bufferedMs);
    commit({phase: 'playing'});
  }
  const flip = () => (active(state.phase) ? pause() : resume());

  function seek(positionMs: number): void {
    if (!current() || waitingForMore) {
      return;
    }
    const {durationMs, bufferedMs} = position();
    const to = Math.max(0, durationMs ? Math.min(positionMs, durationMs) : positionMs);
    setPlace(to, durationMs, bufferedMs);
    if (loaded) {
      seeking = {to, until: Date.now() + SETTLE_MS};
      lastPos = to;
      reached = {key: current()!.key, positionMs: to};
      reporter.moved(to);
      engine.seek(to);
    }
    saver.placeChanged();
    tickers.forEach((fn) => fn());
  }
  function stop(): void {
    endReport();
    forgetFetch();
    engine.stop();
    loaded = false;
    waitingForMore = false;
    expected = seeking = null;
    intent = 'pause';
    q = emptyQueue;
    sources.clear();
    setPlace(0);
    commit({phase: 'idle', message: '', context: null});
    saver.forget();
  }

  const player: Player = {
    getState: () => state,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    position,
    levels: () => engine.levels(),
    play,
    playNext: (songs) => add(songs, insertNext),
    addToQueue: (songs) => add(songs, append),
    removeFromQueue: (key) => {
      const entry = q.entries.find((e) => e.key === key);
      if (!entry) {
        return;
      }
      if (q.entries.length === 1) {
        stop();
        return;
      }
      remember(entry.song);
      streak = streak.filter((k) => k !== key);
      const wasCurrent = entry === current();
      const wasLast = q.index === q.entries.length - 1;
      const playing = active(state.phase) && !waitingForMore;
      q = removeKey(q, key);
      if (!wasCurrent) {
        commit();
        sync();
        extend();
      } else if (wasLast && state.repeat !== 'all') {
        if (playing) {
          atEnd();
        } else if (!waitingForMore) {
          rest('paused', 0);
        } else {
          commit();
        }
      } else if (playing) {
        loadAt(wasLast ? 0 : q.index, 0);
      } else {
        rest('paused', wasLast ? 0 : q.index);
      }
    },
    jumpTo: (key) => {
      const to = jumpToKey(q, key);
      if (to.entries[to.index]?.key === key) {
        moveTo(to.index);
      }
    },
    toggle: () => {
      // One press of the button arrives from the system and from our remote layer; only the first counts.
      if (Date.now() - mediaAt < 700) {
        return;
      }
      toggleAt = Date.now();
      flip();
    },
    pause,
    resume,
    next: () => {
      if (!current() || waitingForMore) {
        return;
      }
      // Repeat One is for songs that end by themselves. Next goes on, and round again.
      const to = step(q, 1, state.repeat === 'one' ? 'all' : state.repeat);
      endReport('skipped');
      if (to >= 0) {
        moveTo(to);
      } else {
        atEnd();
      }
    },
    previous: () => {
      if (!current()) {
        return;
      }
      const to = step(q, -1, state.repeat);
      if (waitingForMore) {
        moveTo(q.index);
      } else if (to < 0 || position().positionMs > RESTART_AFTER_MS) {
        seek(0);
      } else {
        moveTo(to);
      }
    },
    seek,
    setShuffle: (on) => {
      q = on ? shuffleQueue(q, deps.random) : unshuffleQueue(q);
      commit();
      sync();
      extend();
    },
    setRepeat: (repeat) => {
      // Only one of the two can be at work: the last one chosen.
      if (repeat !== 'off') {
        player.setMoreLikeThis(false);
      }
      commit({repeat});
      saver.queueChanged();
      sync();
      extend();
    },
    setMoreLikeThis: (moreLikeThis) => {
      if (moreLikeThis === state.moreLikeThis) {
        return;
      }
      const waited = waitingForMore;
      forgetFetch();
      toldNothingSimilar = false;
      commit(moreLikeThis ? {moreLikeThis, repeat: 'off'} : {moreLikeThis});
      saver.queueChanged();
      if (waited) {
        rest('paused', 0);
      } else {
        sync();
      }
      extend();
    },
    stop,
  };

  function fromMedia(act: () => void): void {
    if (Date.now() - toggleAt < 400) {
      return;
    }
    const before = state.phase;
    act();
    // A "play" while already playing did nothing, so our own remote layer must still get its turn.
    if (state.phase !== before) {
      mediaAt = Date.now();
    }
  }

  function attachServer(next: MusicServer | null): void {
    if (next && server && next.profile.id === server.profile.id) {
      server = next;
      sources.clear();
      sync();
      return;
    }
    if (server) {
      saver.flush();
      endReport();
      deps.taste?.flush();
    }
    forgetFetch();
    if (loaded) {
      engine.stop();
    }
    loaded = false;
    waitingForMore = false;
    expected = seeking = null;
    q = emptyQueue;
    sources.clear();
    heard.clear();
    server = next;
    deps.taste?.use(next ? next.profile.id : null);
    setPlace(0);
    commit({...blank});
    if (!next) {
      return;
    }
    const mine = generation;
    saver.load(next.profile.id).then((found) => {
      if (!found || mine !== generation || q.entries.length) {
        return;
      }
      const {entries, original, index, context, repeat, moreLikeThis} = found.saved;
      q = {entries, original, index};
      setPlace(found.positionMs);
      commit({phase: 'paused', context, repeat, moreLikeThis});
    });
  }

  deps.onSettings(sync);

  return {
    player,
    attachServer,
    onTick: (fn) => {
      tickers.add(fn);
      return () => {
        tickers.delete(fn);
      };
    },
    media: {
      play: () => fromMedia(resume),
      pause: () => fromMedia(pause),
      toggle: () => fromMedia(flip),
    },
  };
}
