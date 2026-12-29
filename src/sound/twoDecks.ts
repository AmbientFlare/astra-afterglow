import type {EngineItem} from '../shared';
import {inStep, MOST_SYNC} from './deckMath';
import {rateFor} from './mixPlan';
import type {Platter} from './platter';
import type {Beat, SongShape} from './shape';

/** A song nobody hears any more leaves its deck after this. */
export const UNHEARD_MS = 8000;
/** A stopped one that was played: somebody may still want it back for a moment. */
export const STOPPED_MS = 3000;
/** Quieter than this nobody hears it. */
const SILENT = 0.02;
/** Closer than this to the cue point, the cue button plays instead of moving it. */
const AT_CUE_MS = 15;
export const SHORTEST_MS = 20;
/** A song that will not come onto the deck for this long is passed over. */
const NOT_COMING_MS = 45_000;

interface Side {
  platter: Platter;
  item: EngineItem | null;
  /** On its way onto the deck. */
  coming: {item: EngineItem; since: number; opening: boolean; play: boolean} | null;
  rate: number;
  cueMs: number;
  /** Sounds only as long as the cue button is down. */
  preview: boolean;
  sync: boolean;
  /** Pushed off the beat on purpose. */
  loose: boolean;
  loop: {fromMs: number; toMs: number; beats: number | null; on: boolean} | null;
  inMs: number | null;
  /** Half steps the notes are moved. */
  key: number;
  /** The crowd has heard it. */
  used: boolean;
  /** Somebody chose it or set it up, so the queue leaves it alone. */
  mine: boolean;
  touched: number;
  unheard: number;
}

export interface FreeDeck {
  item: EngineItem | null;
  coming: boolean;
  positionMs: number;
  durationMs: number;
  running: boolean;
  rate: number;
  beat: Beat | null;
  sync: boolean;
  cueMs: number;
  loop: {fromMs: number; toMs: number; beats: number | null; on: boolean} | null;
  inMs: number | null;
  key: number;
}

/** Two decks that know nothing of each other but the beat, fed from one queue. */
export interface TwoDecks {
  /** Puts a song on a deck. False while people hear that deck. */
  load(side: number, item: EngineItem, o?: {play?: boolean; fed?: boolean}): boolean;
  /** Takes over a song that plays already, at once. */
  adopt(side: number, item: EngineItem, src: string): Promise<boolean>;
  set(side: number, now: {positionMs: number; rate: number; running: boolean; used: boolean}): void;
  view(side: number): FreeDeck;
  current(): number;
  setCurrent(side: number): void;
  /** The songs whose files are needed, most urgent first. */
  wants(): EngineItem[];
  tick(): void;
  queueChanged(): void;
  play(side: number): boolean;
  pause(side: number): void;
  /** All decks at once, for the play button of the whole player. */
  resume(): void;
  halt(): void;
  running(): boolean;
  /** Every song is over. */
  over(): boolean;
  clear(): void;
  seek(side: number, ms: number): void;
  /** Jumps to a mark. The beat goes on, and a stopped deck starts. */
  jump(side: number, ms: number): void;
  cueDown(side: number): void;
  cueUp(side: number): void;
  toStart(side: number): void;
  tempo(side: number, rate: number): void;
  /** False when the songs do not fit on one beat. */
  setSync(side: number, on: boolean): boolean;
  /** Repeats this many beats; the same number again ends it. False without a beat. */
  loop(side: number, beats: number): boolean;
  loopIn(side: number): void;
  loopOut(side: number): boolean;
  /** Ends the loop, or goes back into the last one. */
  reloop(side: number): boolean;
  /** Lets the song go on behind its loop. */
  release(side: number): void;
  /** Makes the loop this many times as long. */
  scaleLoop(side: number, by: number): void;
  beatJump(side: number, beats: number): boolean;
  /** Moves the notes up or down by half steps. */
  shift(side: number, halfSteps: number): void;
  /** Pushes a song forward or back a little. */
  nudge(side: number, ms: number): void;
  grab(side: number): void;
  move(side: number, ms: number): void;
  drop(side: number): void;
}

const LONGEST_LOOP = 64;
const SHORTEST_LOOP = 1 / 32;

export function createTwoDecks(d: {
  platters: [Platter, Platter];
  items(): EngineItem[];
  repeat(): 'off' | 'all' | 'one';
  /** Songs that cannot be played at all. */
  skip(item: EngineItem): boolean;
  exact(item: EngineItem): string;
  shape(item: EngineItem): SongShape | null | undefined;
  startOf(item: EngineItem): number;
  /** How much of a deck gets through its volume and the crossfader. */
  loud(side: number): number;
  level(side: number, gain: number): void;
  /** Slides the crossfader so that this deck is heard. */
  open(side: number): void;
  now(): number;
}): TwoDecks {
  const {now} = d;
  const fresh = (platter: Platter): Side => ({
    platter, item: null, coming: null, rate: 1, cueMs: 0, preview: false, sync: true, loose: false, loop: null, inMs: null, key: 0,
    used: false, mine: false, touched: 0, unheard: 0,
  });
  const sides: [Side, Side] = [fresh(d.platters[0]), fresh(d.platters[1])];
  let cur = 0;
  let over = false;
  /** Which decks go on when the whole player does. */
  let paused: number[] = [];
  /** The music ran out and waits for a song to come. */
  let starved = false;
  const passed = new Set<string>();

  const beatAt = (one: Side, ms = one.platter.positionMs()): Beat | null => {
    const shape = one.item && d.shape(one.item);
    if (!shape) return null;
    return ms < (shape.startMs + shape.endMs) / 2 ? (shape.first ?? shape.last) : (shape.last ?? shape.first);
  };
  const touch = (one: Side): void => {
    one.touched = now();
    one.mine = true;
  };
  const speed = (one: Side, to: number): void => {
    one.platter.speed(to);
  };
  /** The speed at which a deck beats like the other one. null when that would be too far off. */
  const fit = (side: number): {old: Beat; next: Beat; rate: number} | null => {
    const [one, two] = [sides[side], sides[1 - side]];
    const [next, old] = [beatAt(one), beatAt(two)];
    if (next === null || old === null) return null;
    const rate = rateFor(old, next) * two.rate;
    return Math.abs(rateFor(old, next) - 1) > MOST_SYNC ? null : {old, next, rate};
  };
  /** Only one of the two can follow the other. */
  const follows = (side: number): boolean => sides[side].sync && !sides[side].preview && side !== cur;
  const align = (side: number): void => {
    const [one, two] = [sides[side], sides[1 - side]];
    const fits = fit(side);
    if (fits === null || !two.platter.running()) return;
    one.rate = fits.rate;
    speed(one, fits.rate);
    one.platter.seek(inStep(two.platter.positionMs(), fits.old, one.platter.positionMs(), fits.next, 1));
  };
  const keepLoop = (one: Side): void => {
    const at = one.platter.positionMs();
    if (one.loop?.on && (at < one.loop.fromMs - 1 || at >= one.loop.toMs)) one.loop.on = false;
  };
  const put = (one: Side): void => one.platter.loop(one.loop?.on ? one.loop : null);
  const start = (side: number, steady = true): boolean => {
    const one = sides[side];
    if (one.item === null || one.platter.durationMs() === 0) return false;
    one.loose = false;
    if (steady && follows(side)) align(side);
    one.platter.play();
    [over, starved, paused] = [false, false, []];
    return one.platter.running();
  };

  /** What comes next that is not on a deck already. */
  const nextFor = (side: number): EngineItem | null => {
    const items = d.items();
    const other = sides[1 - side];
    const from = items.findIndex((item) => item.key === sides[cur].item?.key);
    for (let step = 1; step <= items.length; step++) {
      const at = from + step;
      if (at >= items.length && d.repeat() !== 'all') return null;
      const item = items[at % items.length];
      if (item.key === other.item?.key || item.key === other.coming?.item.key || passed.has(item.key) || d.skip(item)) continue;
      return item;
    }
    return null;
  };

  const settleIn = (side: number, item: EngineItem): void => {
    const one = sides[side];
    Object.assign(one, {item, rate: 1, preview: false, loose: false, loop: null, inMs: null, key: 0, used: false, unheard: 0, touched: now()});
    d.level(side, 10 ** (item.gainDb / 20));
  };

  /** Brings the coming song onto its deck once it is here. */
  const bring = (side: number): void => {
    const one = sides[side];
    const {coming} = one;
    if (coming === null || coming.opening) return;
    if (d.skip(coming.item) || now() - coming.since > NOT_COMING_MS) {
      passed.add(coming.item.key);
      one.coming = null;
      return;
    }
    const src = d.exact(coming.item);
    if (src === '') return;
    coming.opening = true;
    void one.platter.load(src).then((good) => {
      if (one.coming !== coming) return;
      one.coming = null;
      if (!good) {
        passed.add(coming.item.key);
        one.item = null;
        return;
      }
      settleIn(side, coming.item);
      const at = d.startOf(coming.item);
      one.platter.seek(at);
      one.cueMs = at;
      if (coming.play || starved) {
        if (starved && d.loud(side) < SILENT) d.open(side);
        cur = starved || coming.play ? side : cur;
        start(side);
      }
    });
  };

  const load: TwoDecks['load'] = (side, item, o = {}) => {
    const one = sides[side];
    if (one.platter.running() && !one.preview && d.loud(side) >= SILENT && !o.play) return false;
    one.platter.pause();
    one.preview = false;
    one.coming = {item, since: now(), opening: false, play: o.play ?? false};
    one.mine = !o.fed;
    bring(side);
    return true;
  };

  const ranOut = (side: number): void => {
    const [one, two] = [sides[side], sides[1 - side]];
    one.used = true;
    one.touched = now();
    if (two.platter.running() && !two.preview) return;
    if (side !== cur) return;
    if (d.repeat() === 'one') {
      one.platter.seek(0);
      start(side, false);
      return;
    }
    // Nobody started anything. The music still goes on.
    two.preview = false;
    if (two.item !== null && !two.used) {
      cur = 1 - side;
      if (d.loud(cur) < SILENT) d.open(cur);
      start(cur, false);
    } else if (two.coming !== null || nextFor(1 - side) !== null) {
      starved = true;
    } else {
      over = true;
    }
  };
  sides.forEach((one, side) => (one.platter.onEnd = () => ranOut(side)));

  const hear = (): void => {
    const audible = sides.map((one, side) => (one.platter.running() && !one.preview ? d.loud(side) : 0));
    const [here, there] = [audible[cur], audible[1 - cur]];
    if (there >= SILENT && here < SILENT) {
      const old = sides[cur];
      old.used = true;
      old.touched = now();
      cur = 1 - cur;
    }
    sides.forEach((one, side) => {
      if (audible[side] >= SILENT || !one.platter.running()) one.unheard = now();
      if (audible[side] >= SILENT) one.used = true;
    });
  };

  const feed = (side: number): void => {
    const one = sides[side];
    if (one.coming !== null) return bring(side);
    if (side === cur && !(starved || (one.item === null && !sides[1 - side].platter.running()))) return;
    const next = nextFor(side);
    if (one.item !== null && !starved) {
      const running = one.platter.running();
      if (running && (!one.used || now() - one.unheard < UNHEARD_MS)) return;
      if (!running && one.used && now() - one.touched < STOPPED_MS) return;
      // It waits for its turn, and is still the right one.
      if (!running && !one.used && (one.mine || next === null || next.key === one.item.key)) return;
    }
    if (next === null || next.key === one.item?.key) return;
    load(side, next, {fed: true});
  };

  const keepStep = (side: number): void => {
    const [one, two] = [sides[side], sides[1 - side]];
    if (!follows(side) || one.item === null) return;
    const fits = fit(side);
    if (fits === null) return;
    if (!one.platter.running() || !two.platter.running() || one.loose) {
      if (!one.loose && one.rate !== fits.rate) speed(one, (one.rate = fits.rate));
      return;
    }
    const at = one.platter.positionMs();
    const off = inStep(two.platter.positionMs(), fits.old, at, fits.next, 1) - at;
    const pull = Math.abs(off) < 2 ? 0 : Math.max(-0.01, Math.min(0.01, off / 1000));
    one.rate = fits.rate;
    speed(one, fits.rate * (1 + pull));
  };

  /** The beat at or just before this place. */
  const beatFrom = (one: Side, ms: number): number | null => {
    const beat = beatAt(one, ms);
    return beat === null ? null : beat.atMs + Math.floor((ms - beat.atMs + 30) / beat.everyMs) * beat.everyMs;
  };
  const beatClose = (one: Side, ms: number): number => {
    const beat = beatAt(one, ms);
    return beat === null ? ms : Math.max(0, beat.atMs + Math.round((ms - beat.atMs) / beat.everyMs) * beat.everyMs);
  };

  const decks: TwoDecks = {
    load,
    async adopt(side, item, src) {
      const one = sides[side];
      const coming = (one.coming = {item, since: now(), opening: true, play: false});
      const good = await one.platter.load(src);
      if (one.coming !== coming) return false;
      one.coming = null;
      if (good) settleIn(side, item);
      return good;
    },
    set(side, at) {
      const one = sides[side];
      one.used = at.used;
      one.rate = at.rate;
      speed(one, at.rate);
      one.platter.seek(at.positionMs);
      one.cueMs = at.used ? d.startOf(one.item!) : at.positionMs;
      if (at.running) one.platter.play();
    },
    view(side) {
      const {platter, item, coming, rate, sync, cueMs, loop, inMs, key} = sides[side];
      return {
        item, coming: coming !== null, positionMs: platter.positionMs(), durationMs: platter.durationMs(), running: platter.running(), rate,
        beat: beatAt(sides[side]), sync, cueMs, loop, inMs, key,
      };
    },
    current: () => cur,
    setCurrent(side) {
      cur = side;
    },
    wants() {
      const near = [sides[cur], sides[1 - cur]].flatMap(({coming, item}) => [coming?.item, item]).filter((one) => one !== null && one !== undefined);
      const next = nextFor(1 - cur);
      return [...near.filter((one) => d.exact(one) === ''), ...near.filter((one) => d.exact(one) !== ''), ...(next === null ? [] : [next])];
    },
    tick() {
      hear();
      feed(0);
      feed(1);
      keepStep(0);
      keepStep(1);
    },
    queueChanged() {
      const items = d.items();
      for (const one of sides) {
        // Moving a song in the queue gives it another key.
        for (const has of [one, one.coming]) {
          if (has?.item) has.item = items.find((item) => item.key === has.item!.key) ?? items.find((item) => item.url === has.item!.url) ?? has.item;
        }
      }
      if (over && nextFor(cur) !== null) over = false;
    },
    play(side) {
      const one = sides[side];
      touch(one);
      if (one.preview) {
        // Play while the cue button is down: it just goes on.
        one.preview = false;
        return true;
      }
      return start(side);
    },
    pause(side) {
      touch(sides[side]);
      sides[side].preview = false;
      sides[side].platter.pause();
    },
    resume() {
      const which = paused.length > 0 ? paused : [cur];
      if (over) {
        over = false;
        sides[cur].platter.seek(0);
      }
      for (const side of which) start(side, false);
    },
    halt() {
      paused = [0, 1].filter((side) => sides[side].platter.running());
      starved = false;
      for (const one of sides) one.platter.pause();
    },
    running: () => starved || sides.some((one) => one.platter.running() && !one.preview),
    over: () => over,
    clear() {
      for (const one of sides) {
        one.platter.unload();
        Object.assign(one, fresh(one.platter), {sync: one.sync});
      }
      [over, starved, paused, cur] = [false, false, [], 0];
      passed.clear();
    },
    seek(side, ms) {
      const one = sides[side];
      touch(one);
      over = false;
      one.platter.seek(ms);
      keepLoop(one);
    },
    jump(side, ms) {
      const one = sides[side];
      touch(one);
      const running = one.platter.running();
      const [here, there] = [beatAt(one), beatAt(one, ms)];
      one.platter.seek(running && here && there ? inStep(one.platter.positionMs(), here, ms, there, 1) : ms);
      keepLoop(one);
      if (!running) start(side);
    },
    cueDown(side) {
      const one = sides[side];
      if (one.item === null) return;
      touch(one);
      if (one.platter.running() && !one.preview) {
        one.platter.pause();
        one.platter.seek(one.cueMs);
        keepLoop(one);
      } else if (Math.abs(one.platter.positionMs() - one.cueMs) > AT_CUE_MS) {
        one.cueMs = one.platter.positionMs();
      } else if (!one.preview) {
        one.preview = true;
        one.platter.play();
      }
    },
    cueUp(side) {
      const one = sides[side];
      if (!one.preview) return;
      one.preview = false;
      one.platter.pause();
      one.platter.seek(one.cueMs);
    },
    toStart: (side) => decks.seek(side, 0),
    tempo(side, rate) {
      const one = sides[side];
      touch(one);
      if (follows(side)) one.sync = false;
      one.rate = Math.min(1.5, Math.max(0.5, rate));
      speed(one, one.rate);
    },
    setSync(side, on) {
      const one = sides[side];
      touch(one);
      if (on && sides[1 - side].item !== null && fit(side) === null) return false;
      one.sync = on;
      if (!on) return true;
      one.loose = false;
      // The one that is told to follow does so, even when it is the louder one.
      if (side === cur && fit(side) !== null) {
        align(side);
      } else if (one.platter.running()) {
        align(side);
      }
      return true;
    },
    loop(side, beats) {
      const one = sides[side];
      touch(one);
      if (one.loop?.on && one.loop.beats === beats) {
        one.loop.on = false;
        put(one);
        return true;
      }
      const at = one.platter.positionMs();
      const beat = beatAt(one, at);
      if (beat === null) return false;
      // A loop that runs keeps its start.
      const fromMs = one.loop?.on ? one.loop.fromMs : Math.max(0, beatFrom(one, at)!);
      const toMs = fromMs + beats * beat.everyMs;
      if (toMs > one.platter.durationMs() || toMs - fromMs < SHORTEST_MS) return false;
      one.loop = {fromMs, toMs, beats, on: true};
      put(one);
      return true;
    },
    loopIn(side) {
      const one = sides[side];
      touch(one);
      one.inMs = beatClose(one, one.platter.positionMs());
    },
    loopOut(side) {
      const one = sides[side];
      touch(one);
      if (one.inMs === null) return false;
      const toMs = beatClose(one, one.platter.positionMs());
      if (toMs - one.inMs < SHORTEST_MS) return false;
      const every = beatAt(one)?.everyMs;
      one.loop = {fromMs: one.inMs, toMs, beats: every ? Math.round(((toMs - one.inMs) / every) * 100) / 100 : null, on: true};
      one.inMs = null;
      put(one);
      return true;
    },
    reloop(side) {
      const one = sides[side];
      touch(one);
      if (one.loop === null) return false;
      one.loop.on = !one.loop.on;
      if (one.loop.on) {
        one.platter.seek(one.loop.fromMs);
        if (follows(side) && one.platter.running()) one.loose = false;
      }
      put(one);
      return true;
    },
    release(side) {
      const one = sides[side];
      if (one.loop) one.loop.on = false;
      put(one);
    },
    scaleLoop(side, by) {
      const one = sides[side];
      touch(one);
      if (one.loop === null) return;
      const beats = one.loop.beats === null ? null : one.loop.beats * by;
      const toMs = one.loop.fromMs + (one.loop.toMs - one.loop.fromMs) * by;
      if (toMs - one.loop.fromMs < SHORTEST_MS || toMs > one.platter.durationMs()) return;
      if (beats !== null && (beats > LONGEST_LOOP || beats < SHORTEST_LOOP)) return;
      one.loop = {...one.loop, toMs, beats};
      put(one);
    },
    beatJump(side, beats) {
      const one = sides[side];
      const beat = beatAt(one);
      if (beat === null) return false;
      touch(one);
      const by = beats * beat.everyMs;
      const to = one.platter.positionMs() + by;
      if (to < 0 || to >= one.platter.durationMs()) return false;
      // A loop that runs goes along.
      const {loop} = one;
      const along = loop?.on && loop.fromMs + by >= 0 && loop.toMs + by <= one.platter.durationMs();
      one.platter.seek(to);
      if (along) one.loop = {...loop, fromMs: loop.fromMs + by, toMs: loop.toMs + by};
      else if (loop) loop.on = false;
      put(one);
      return true;
    },
    shift(side, halfSteps) {
      const one = sides[side];
      touch(one);
      one.key = halfSteps;
      one.platter.shift(halfSteps);
    },
    nudge(side, ms) {
      const one = sides[side];
      touch(one);
      one.loose = true;
      one.platter.seek(Math.max(0, one.platter.positionMs() + ms));
      keepLoop(one);
    },
    grab(side) {
      touch(sides[side]);
      sides[side].platter.grab();
    },
    move(side, ms) {
      sides[side].platter.move(ms);
    },
    drop(side) {
      const one = sides[side];
      touch(one);
      one.platter.drop();
      if (one.platter.running() && follows(side) && !one.loose) align(side);
    },
  };
  return decks;
}
