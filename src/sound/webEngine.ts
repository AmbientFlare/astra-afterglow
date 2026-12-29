import {createAwake} from './awake';
import type {Engine, EngineItem, EngineStatus} from '../shared';
import type {Deck} from './deck';
import type {SongFiles} from './files';
import {faderLoud, inStep, MOST_SYNC} from './deckMath';
import {beatFade, LEAD_MS, type MixPlan, plainFade, planMix, rateFor} from './mixPlan';
import {BINS, type Output} from './output';
import type {Shapes} from './shapes';
import {noStats} from './silentEngine';
import type {Beat, SongShape} from './shape';
import type {GrabSource} from './grabBox';
import {createStep, type Step} from './step';
import {createTwoDecks, type TwoDecks} from './twoDecks';

export const TICK_MS = 50;
const TAIL_MS = 4000;
/** A stream with nothing to play for this long is given up, and the whole song is fetched. */
export const SLOW_MS = 15_000;
/** A song that will not come for this long is skipped. */
export const GIVE_UP_MS = 30_000;
/** Too big to hold in memory: sets and mixes are streamed instead. */
export const LONG_MS = 20 * 60_000;
const PRELOAD_MS = 10_000;
/** After the server stopped answering, the music tries to come back this often. */
export const RETRY_MS = 10_000;
const NO_FORMAT = 'This format cannot be played here.';

/** How a change that somebody asked for goes: long on the beat, short without one. */
const ASKED_MIX_MS = 8000;
const ASKED_PLAIN_MS = 4000;
const ASKED_WAIT_MS = 800;

/** A waiting song further off than this jumps. Closer, it runs a little faster or slower, which lands more exactly. */
const JUMP_MS = 120;
const PULL_MS = 100;
const MOST_PULL = 0.4;
const NEAR_MS = 2;

/** Mixing by hand, a song that nobody mixed still goes over into the next one, this quickly. */
const HAND_END_MS = 1500;
/** The song of the other deck counts as the playing one from here on. */
const OVER = 0.98;
/** Back to automatic in the middle of a mix: it is finished this gently. */
const HAND_BACK_MS = 2500;
/** Auto DJ goes on by itself when nobody touched the decks for this long and the song is nearly over. */
const IDLE_MS = 8000;
/** A fader that just arrived may shake a little. */
const ARRIVED_MS = 700;
/** Longer songs do not fit on the two free decks. */
export const MOST_FREE_MS = 10 * 60_000;
/** Handing a song from a free deck back to a player: this close is not heard, and this long is enough trying. */
const CLOSE_MS = 5;
const MOST_LEAVING_MS = 5000;

/** Who mixes: Auto DJ, nobody (one song after another), or somebody on two free decks. */
export type Mode = 'auto' | 'turns' | 'free';

/** On the free decks the middle of the fader lets both songs through whole, as DJs expect. */
export const openLoud = (at: number): [number, number] => [Math.min(1, 2 * (1 - at)), Math.min(1, 2 * at)];

/** What one of the two decks is doing. */
export interface DeckNow {
  /** '' when it is empty. */
  key: string;
  url: string;
  positionMs: number;
  durationMs: number;
  running: boolean;
  rate: number;
  /** The song that counts as playing. */
  current: boolean;
  beat: Beat | null;
}

/** The two decks in somebody's hands. Side 0 is left, 1 is right. */
export interface HandMix {
  /** On: no mix starts by itself. Off: a mix that was begun is finished. */
  setHand(on: boolean): void;
  hand(): boolean;
  /** Puts the next song on the other deck right away, not just before it is needed. */
  setReadyEarly(on: boolean): void;
  decks(): [DeckNow, DeckNow];
  /** Starts or stops the deck that is not the playing one. False when it has nothing ready. */
  run(on: boolean): boolean;
  /** Moves in the song of the other deck. */
  cue(ms: number): void;
  /** Jumps in the song of either deck. The beat goes on where it can. */
  jumpTo(side: number, ms: number): void;
  fader(): number;
  /** False when there is nothing on the other deck yet. */
  setFader(at: number): boolean;
  setTempo(side: number, rate: number): void;
  /** Keeps the other deck on the beat of the playing one. False when the songs do not fit. */
  setSync(on: boolean): boolean;
  synced(): boolean;
  setKeepPitch(on: boolean): void;
  setMode(mode: Mode): void;
  mode(): Mode;
  /** The two free decks, while they play. */
  free(): TwoDecks | null;
  /** Puts a song of the queue on a free deck. False while people hear that deck. */
  put(side: number, key: string): boolean;
}

/** Where the music is in its beat, in real time from now. */
export interface Grid {
  everyMs: number;
  toBeatMs: number;
  toBarMs: number;
}
export interface WebEngine extends Engine, HandMix {
  leftMs(): number;
  /** Goes to the next song at the next good moment. False when there is none to go to. */
  mixNow(): boolean;
  /** Still on its way to a change that was asked for. */
  changing(): boolean;
  /** null when the song has no steady beat, or is not studied yet. */
  grid(): Grid | null;
  /** An uncompressed copy of the song that plays now, and where the song is. null without one. */
  loopFrom(): {src: string; positionMs: number; rate: number; side: number} | null;
  /** What a deck can give to a grab pad. null is the deck that plays. */
  grabFrom(side: number | null): GrabSource | null;
  /** The speed of the song that plays now. */
  pace(): number;
  /** The song waits, unheard, while a part of it repeats: no mix starts and nothing is skipped. */
  hold(): void;
  /** False again as soon as somebody jumps or another song plays. */
  held(): boolean;
  /** Brings the waiting song to this spot. `steady`: it is about to be heard, so its speed is left alone. */
  follow(ms: number, rate: number, steady: boolean): void;
  letGo(): void;
}

/** The real sound: two players that take turns, and downloads that stay ahead of them. */
export function createWebEngine(d: {
  output: Omit<Output, 'useSpeakers' | 'rack' | 'loops' | 'sampler' | 'grabs' | 'clock' | 'phones' | 'strips'>;
  files: SongFiles;
  /** How far the volume of a deck is open, 0..1. */
  volumeOf?: (side: number) => number;
  /** Whole songs with short fades, and no beats forced together. */
  wholeSongs?: () => boolean;
  onTooLong?: (item: EngineItem) => void;
  canPlay: Engine['canPlay'];
  now?: () => number;
  /** For laying the beats of two songs over each other. */
  shapes?: Shapes;
  /** Each mix as long as suits the two songs; crossfadeMs is then only the most. */
  fitted?: () => boolean;
  /** What somebody corrected in the beats of a song. */
  correct?: (url: string, shape: SongShape) => SongShape;
}): WebEngine {
  const {output, files, canPlay, shapes} = d;
  const fitted = d.fitted ?? (() => false);
  const now = d.now ?? (() => performance.now());
  let items: EngineItem[] = [];
  let index = -1;
  let playing = false;
  let ended = false;
  let error = '';
  let errorAt = 0;
  let failed: EngineStatus['failed'] = [];
  let options: {crossfadeMs: number; repeat: 'off' | 'all' | 'one'} = {crossfadeMs: 0, repeat: 'off'};
  let [deck, spare]: Deck[] = output.decks;
  /** Not opened yet: where the song should start. null once a player has it. */
  let waitingAt: number | null = null;
  /** The stream let us down, so only the whole song will do. */
  let whole = false;
  /** When the song last had sound to give. */
  let goodAt = 0;
  /** The spare player is still fading out the last song until then. */
  let fadingUntil = 0;
  /** The song the spare player holds ready. */
  let readied = '';
  let readiedUrl = '';
  let readyEarly = false;
  /** Where in the readied song it will come in. */
  let readiedAt = 0;
  /** How the readied song joins on the beat, or null for a plain mix. */
  let plan: MixPlan | null = null;
  /** The clock of this song can be trusted: browsers land a little off when they jump in a compressed one. */
  let exact = true;
  /** The readied song already runs, silently, to get in step. */
  let leading = false;
  /** The beats are kept together until the mix is over. */
  let mixing: MixPlan | null = null;
  let step: Step = createStep();
  /** The speed of the spare player while somebody mixes by hand. */
  let other: Step = createStep();
  let hand = false;
  /** The spare player was started by hand. */
  let started = false;
  let sync = true;
  let fader = 0;
  let keepPitch = false;
  /** Somebody asked for the next song: this one ends here instead. */
  let early: number | null = null;
  let held = false;
  /** How far the waiting song is from where it should be. */
  let offMs = 0;
  let mode: Mode = 'auto';
  /** Auto DJ is off, but somebody asked for this one mix. */
  let once = false;
  let touchedAt = 0;
  let arrivedAt = -ARRIVED_MS;
  /** The free decks are being loaded. */
  let entering = false;
  let active = false;
  /** On the way back from the free decks. */
  let leaving: {since: number; jumpedAt: number; close: number} | null = null;
  let mixAfter = false;
  const told = new Set<string>();
  let awake: ReturnType<typeof createAwake> | null = null;

  const isFailed = (key: string): boolean => failed.some((one) => one.key === key);

  const streams = (item: EngineItem): boolean => item.headers === undefined && /^https?:/.test(item.url);

  /** Where this song can be played from now, or ''. */
  const sourceOf = (item: EngineItem, mayStream: boolean): string => {
    const src = files.look(item.url)?.src ?? '';
    return src === '' && mayStream && streams(item) ? item.url : src;
  };

  const exactOf = (item: EngineItem): string => shapes?.exact(item.url) ?? '';

  const nextIndex = (): number => {
    for (let step = 1; step < items.length; step++) {
      const at = index + step;
      if (at >= items.length && options.repeat !== 'all') return -1;
      if (!isFailed(items[at % items.length].key)) return at % items.length;
    }
    return -1;
  };

  const sideOf = (one: Deck): number => (one === output.decks[0] ? 0 : 1);

  const clearSpare = (): void => {
    if (started) deck.loud(1);
    started = false;
    other.reset();
    fader = sideOf(deck);
    spare.close();
    readied = '';
    plan = null;
    leading = false;
    fadingUntil = 0;
    if (mixing !== null) step.release(deck, now());
    mixing = null;
  };

  const setHand = (on: boolean): void => {
    if (on === hand) return;
    hand = on;
    early = null;
    if (fadingUntil === 0 && leading) clearSpare();
    for (const one of output.decks) one.keepPitch(on && keepPitch);
    if (on) return;
    if (started && spareLoud() > Math.SQRT1_2) {
      takeOver(HAND_BACK_MS);
    } else if (started) {
      const loud = faderLoud(fader);
      started = false;
      readied = '';
      deck.fade(loud[sideOf(deck)], 1, HAND_BACK_MS);
      spare.fade(loud[sideOf(spare)], 0, HAND_BACK_MS);
      fader = sideOf(deck);
      fadingUntil = now() + HAND_BACK_MS;
    } else if (fadingUntil === 0 && readied !== '') {
      clearSpare();
    }
    step.release(deck, now());
  };
  /** Somebody mixes this one by hand. */
  const grab = (): void => {
    touchedAt = now();
    setHand(true);
  };
  /** That one mix is over, so whoever mixed before goes on. */
  const mixed = (): void => {
    once = false;
    if (!hand || mode !== 'auto') return;
    hand = false;
    early = null;
    for (const one of output.decks) one.keepPitch(false);
    step.release(deck, now());
  };

  const start = (): void => {
    output.wake();
    deck.play().catch((e: unknown) => {
      // The browser wants a click first. Anything else also arrives as a failure.
      if (e instanceof DOMException && e.name === 'NotAllowedError') playing = false;
    });
  };

  const letGo = (): void => {
    if (!held) return;
    held = false;
    deck.speed(step.rate());
  };

  const go = (to: number, positionMs: number): void => {
    letGo();
    clearSpare();
    deck.close();
    step.reset();
    early = null;
    once = false;
    index = to;
    waitingAt = positionMs;
    whole = false;
    ended = false;
    error = '';
    goodAt = now();
    tick();
  };

  const fail = (why: string): void => {
    failed.push({key: items[index].key, error: why});
    const next = nextIndex();
    if (next >= 0) return go(next, 0);
    clearSpare();
    deck.close();
    waitingAt = 0;
    error = why;
    errorAt = now();
  };

  /** Starts again at the first song that did not come. Songs in a format nobody can play stay out. */
  const comeBack = (): void => {
    const lost = failed.filter((one) => one.error !== NO_FORMAT).map((one) => one.key);
    failed = failed.filter((one) => one.error === NO_FORMAT);
    const first = items.findIndex((item) => lost.includes(item.key));
    go(first < 0 ? index : first, 0);
  };

  const fetchWhole = (positionMs: number): void => {
    const direct = deck.src() === items[index].url;
    deck.close();
    step.reset();
    // The whole song was already here and still will not play.
    if (!direct) return fail(NO_FORMAT);
    waitingAt = positionMs;
    whole = true;
    goodAt = now();
  };

  const openCurrent = (item: EngineItem): void => {
    const src = exactOf(item) || sourceOf(item, !whole);
    if (src === '') return;
    exact = src === exactOf(item) || !waitingAt;
    deck.level(10 ** (item.gainDb / 20));
    deck.fade(1, 1, 0);
    deck.open(src, waitingAt ?? 0);
    waitingAt = null;
    goodAt = now();
    if (playing) start();
  };

  /** Moves within the playing song, in its uncompressed copy when there is one. */
  const seekTo = (ms: number): boolean => {
    letGo();
    early = null;
    once = false;
    const better = exactOf(items[index]);
    exact = better !== '';
    if (!exact || deck.src() === better) return deck.seek(ms);
    if (fadingUntil > 0) clearSpare();
    const pace = hand ? step.rate() : 1;
    step.reset();
    if (!started) deck.fade(1, 1, 0);
    deck.open(better, ms);
    step.turn(deck, pace);
    if (playing) start();
    return true;
  };

  /** Hands over to the next song, already open in the spare player. */
  const swap = (to: number, fadeMs: number): void => {
    [deck, spare] = [spare, deck];
    fader = sideOf(deck);
    index = to;
    early = null;
    readied = '';
    exact = readiedAt === 0 || deck.src() === exactOf(items[to]);
    mixing = leading ? plan : null;
    if (mixing === null) step.reset();
    plan = null;
    const running = leading;
    leading = false;
    whole = false;
    goodAt = now();
    deck.fade(fadeMs > 0 ? 0 : 1, 1, fadeMs);
    if (!running) start();
    if (fadeMs > 0) {
      spare.fade(1, 0, fadeMs);
      fadingUntil = now() + fadeMs;
    } else {
      spare.close();
    }
    mixed();
  };

  /** The song on the other deck becomes the playing one, just as loud and fast as it is. */
  const takeOver = (fadeMs: number): void => {
    const to = items.findIndex((item) => item === readiedItem());
    if (to < 0) return clearSpare();
    letGo();
    const loud = faderLoud(fader);
    [deck, spare] = [spare, deck];
    [step, other] = [other, step];
    other.reset();
    index = to;
    early = null;
    readied = '';
    started = false;
    whole = false;
    exact = deck.src() === exactOf(items[to]);
    goodAt = now();
    fader = sideOf(deck);
    deck.fade(loud[fader], 1, fadeMs);
    if (loud[1 - fader] > 0.05 && fadeMs > 500) {
      spare.fade(loud[1 - fader], 0, fadeMs);
      fadingUntil = now() + fadeMs;
    } else {
      spare.close();
    }
    arrivedAt = now();
    mixed();
  };

  const songEnded = (early = false): void => {
    if (index < 0 || waitingAt !== null) return;
    const item = items[index];
    const at = deck.positionMs();
    if (!early && deck.src() === item.url && at < item.durationMs - 10_000) return fetchWhole(at);
    if (started && readiedItem() !== undefined) return takeOver(300);
    if (options.repeat === 'one' || (options.repeat === 'all' && items.length === 1)) {
      seekTo(0);
      return start();
    }
    const next = nextIndex();
    if (next < 0) {
      ended = true;
      playing = false;
      deck.pause();
    } else if (readied === items[next].key) {
      swap(next, 0);
    } else {
      go(next, 0);
    }
  };

  for (const one of output.decks) {
    one.onEnd = () => {
      if (one === deck && !held) songEnded();
    };
    one.onFail = () => {
      if (one === deck && waitingAt === null) fetchWhole(deck.positionMs());
      else if (one === spare) clearSpare();
    };
  }

  const lengthOf = (): number => (active ? free!.view(free!.current()).durationMs : deck.durationMs()) || items[index]?.durationMs || 0;
  const hasSound = (): boolean => deck.ready() || lengthOf() - deck.positionMs() < 500;

  const shapeOf = (item: EngineItem): SongShape | null | undefined => {
    const shape = shapes?.look(item.url, files.look(item.url)?.src ?? '');
    return shape && d.correct ? d.correct(item.url, shape) : shape;
  };

  /** Where the music is over, which can be long before the file is. */
  const endOf = (): number => Math.min(lengthOf(), shapeOf(items[index])?.endMs ?? Infinity, early ?? Infinity);
  /** Songs of one album run on without a mix, unless this one fades away first. */
  const mayMix = (next: EngineItem): boolean => early !== null || next.join === 'crossfade' || lengthOf() - endOf() > TAIL_MS;
  const startOf = (item: EngineItem): number => {
    const gap = shapeOf(item)?.gaps[0];
    return gap?.fromMs === 0 && gap.toMs < item.durationMs ? gap.toMs - 100 : 0;
  };

  /** The beats nearest to a moment in the playing song. */
  const beatNear = (shape: SongShape, ms: number): Beat | null =>
    ms < (shape.startMs + shape.endMs) / 2 ? (shape.first ?? shape.last) : (shape.last ?? shape.first);
  /** The playing song, as if it ended where somebody wants the next one. */
  const oldShape = (): SongShape | null | undefined => {
    const shape = shapeOf(items[index]);
    if (!shape || early === null) return shape;
    return {...shape, endMs: endOf(), last: beatNear(shape, early), calmOut: ASKED_PLAIN_MS};
  };
  const mostMix = (): number => Math.min(early === null ? options.crossfadeMs : ASKED_MIX_MS, lengthOf() / 3);

  /** Jumps over dead air. True when that ended the song. */
  const skipSilence = (): boolean => {
    const at = deck.positionMs();
    const gap = shapeOf(items[index])?.gaps.find((one) => at >= one.fromMs + 300 && at < one.toMs - 300);
    if (gap === undefined || !playing) return false;
    if (gap.toMs < lengthOf() - 1000) {
      seekTo(gap.toMs - 100);
      return false;
    }
    songEnded(true);
    return true;
  };

  /** Works out the beats of this song and the next in good time. */
  const planFor = (item: EngineItem): MixPlan | null => {
    const old = oldShape();
    const next = shapeOf(item);
    if (!old || !next || !exact || exactOf(item) === '' || mostMix() === 0 || !mayMix(item)) return null;
    if (early === null && d.wholeSongs?.()) return null;
    const most = mostMix();
    return planMix(old, next, fitted() ? Math.min(most, beatFade(old, next)) : most);
  };

  const getFiles = (): void => {
    const want: EngineItem[] = [];
    if (waitingAt !== null) want.push(items[index]);
    else if (hasSound() && options.repeat !== 'one') {
      for (let step = 1; step <= 2; step++) {
        const at = index + step;
        const item = items[options.repeat === 'all' ? at % items.length : at];
        if (item === undefined || item.key === items[index].key || isFailed(item.key)) continue;
        if (!(item.durationMs > LONG_MS && streams(item))) want.push(item);
      }
      // A song that came straight from the server is needed whole to find its last beats and its silence.
      const item = items[index];
      if (shapes !== undefined && item.durationMs <= LONG_MS && deck.src() === item.url && shapeOf(item) === undefined) {
        want.push(item);
      }
    }
    const used = [deck.src(), spare.src()];
    files.want(want, used);
    const near = [items[index], items[nextIndex()]].flatMap((item) => (item === undefined ? [] : [item.url]));
    shapes?.keep(near, used);
  };

  /** Moving a song in the queue gives it another key. It is still the song on the deck. */
  const readiedItem = (): EngineItem | undefined => {
    if (readied === '') return undefined;
    const item = items.find((one) => one.key === readied) ?? items.find((one, i) => i > index && one.url === readiedUrl);
    if (item !== undefined) readied = item.key;
    return item;
  };
  const spareBeat = (): Beat | null => {
    const item = readiedItem();
    const shape = item === undefined ? null : shapeOf(item);
    return shape ? beatNear(shape, spare.positionMs()) : null;
  };
  /** The beats of both decks, when they are close enough to be kept together. */
  const pair = (): {old: Beat; next: Beat; rate: number} | null => {
    const shape = items[index] === undefined ? null : shapeOf(items[index]);
    const old = shape ? beatNear(shape, deck.positionMs()) : null;
    const next = spareBeat();
    if (old === null || next === null) return null;
    const rate = rateFor(old, next);
    return Math.abs(rate - 1) > MOST_SYNC ? null : {old, next, rate};
  };
  const intoStep = (beats: number): void => {
    const two = pair();
    if (two === null) return;
    other.turn(spare, two.rate * step.rate());
    spare.seek(inStep(deck.positionMs(), two.old, spare.positionMs(), two.next, beats));
  };
  const spareLoud = (): number => faderLoud(fader)[sideOf(spare)];

  /** Keeps the next song ready on the other deck, and leaves the mixing to somebody. */
  const prepareByHand = (): void => {
    if (started) {
      if (readiedItem() === undefined) return clearSpare();
      const two = sync ? pair() : null;
      if (two === null || !playing || (held && Math.abs(offMs) > 5)) return;
      const outMs = deck.positionMs();
      const inMs = inStep(outMs, two.old, spare.positionMs(), two.next, 1);
      other.hold(deck, spare, {outMs, inMs, fadeMs: 0, rate: two.rate}, spareLoud() > 0.05, step.rate());
      return;
    }
    const next = options.repeat === 'one' ? -1 : nextIndex();
    if (next < 0) {
      if (readied !== '') clearSpare();
      return;
    }
    const item = items[next];
    const better = exactOf(item);
    if (readied !== item.key || (better !== '' && spare.src() !== better)) {
      const same = readied === item.key;
      const at = same ? spare.positionMs() : null;
      const pace = same ? other.rate() : 1;
      const src = better || sourceOf(item, item.durationMs > LONG_MS);
      if (src === '') {
        if (!same && readied !== '') clearSpare();
        return;
      }
      clearSpare();
      spare.level(10 ** (item.gainDb / 20));
      spare.fade(0, 0, 0);
      spare.keepPitch(keepPitch);
      spare.open(src, at ?? startOf(item));
      other.turn(spare, pace);
      readied = item.key;
      readiedUrl = item.url;
      readiedAt = at ?? startOf(item);
    }
    // Nobody mixed. The music still goes on.
    const left = endOf() - deck.positionMs();
    if (playing && !held && spare.ready() && left <= HAND_END_MS && left > 200 && mayMix(item)) swap(next, left);
  };

  /** Opens the next song in good time, and mixes it in when asked to. */
  const prepareNext = (): void => {
    const at = deck.positionMs();
    // The next song was not here in time, so the change waits for it.
    if (early !== null && !leading && early - at < 500) early = at + ASKED_PLAIN_MS + ASKED_WAIT_MS;
    const left = endOf() - at;
    const next = options.repeat === 'one' ? -1 : nextIndex();
    const item = items[next];
    const wanted = next < 0 ? null : planFor(item);
    // Too late to come in on the beat: then it is a plain mix.
    const fits = wanted !== null && (leading || at < wanted.outMs - LEAD_MS + 4 * TICK_MS) ? wanted : null;
    const most = mostMix();
    const mix = early !== null ? Math.min(most, ASKED_PLAIN_MS) : fitted() && next >= 0 ? Math.min(most, plainFade(oldShape(), shapeOf(item))) : most;
    const mixAt = fits?.outMs ?? endOf() - mix;
    if (next < 0 || (!readyEarly && at < mixAt - PRELOAD_MS)) {
      if (readied !== '') clearSpare();
      return;
    }
    const better = exactOf(item);
    if (readied !== item.key || (!leading && better !== '' && spare.src() !== better)) {
      if (readied !== '') clearSpare();
      const src = better || sourceOf(item, item.durationMs > LONG_MS);
      if (src === '') return;
      spare.level(10 ** (item.gainDb / 20));
      spare.fade(0, 0, 0);
      spare.open(src, 0);
      readied = item.key;
      readiedUrl = item.url;
      readiedAt = 0;
    }
    const inAt = fits === null ? startOf(item) : fits.inMs - LEAD_MS * fits.rate;
    if (leading ? !playing || at < mixAt - LEAD_MS - 500 : inAt !== readiedAt) {
      // The plan changed, or the music was paused or moved during the silent start.
      if (leading) spare.pause();
      leading = false;
      plan = fits;
      spare.seek(inAt);
      readiedAt = inAt;
      return;
    }
    if (!leading) plan = fits;
    if (!playing || !spare.ready() || !mayMix(item)) return;
    if (fits === null || plan === null) {
      if (mix > 0 && left <= mix && left > 200) swap(next, left);
      return;
    }
    if (!leading && at >= plan.outMs - LEAD_MS) {
      leading = true;
      // The playing song is always at its own speed when the next one is fitted to it.
      deck.speed(1);
      step.reset();
      spare.speed(plan.rate);
      spare.play().catch(() => undefined);
    } else if (leading) {
      step.hold(deck, spare, plan, false);
      if (at >= plan.outMs) swap(next, plan.fadeMs);
    }
  };

  const playable = (item: EngineItem): boolean => !isFailed(item.key) && canPlay(item.codec, item.container);
  const freeLoud = (side: number): number => openLoud(fader)[side] * (d.volumeOf?.(side) ?? 1);
  const openFader = (): void => output.decks.forEach((one, side) => one.loud(openLoud(fader)[side]));
  const free =
    output.platters === undefined
      ? null
      : createTwoDecks({
          platters: output.platters,
          items: () => items,
          repeat: () => options.repeat,
          skip: (item) => !playable(item) || item.durationMs > MOST_FREE_MS || (files.look(item.url)?.error ?? '') !== '',
          exact: exactOf,
          shape: shapeOf,
          startOf,
          loud: freeLoud,
          level: (side, gain) => output.decks[side].level(gain),
          open(side) {
            fader = side;
            openFader();
          },
          now,
        });

  /** Puts the songs on the free decks. Until that is done, the players go on. */
  function enterFree(): void {
    const item = items[index];
    const src = exactOf(item);
    if (free === null || entering || started || held || fadingUntil > 0 || src === '') return;
    entering = true;
    const side = sideOf(deck);
    const next = readiedItem();
    const nextSrc = next === undefined ? '' : exactOf(next);
    void Promise.all([free.adopt(side, item, src), next === undefined || nextSrc === '' ? false : free.adopt(1 - side, next, nextSrc)]).then(([good, both]) => {
      entering = false;
      if (!good || mode !== 'free' || !hand || items[index]?.url !== item.url || sideOf(deck) !== side || started || held || fadingUntil > 0 || waitingAt !== null || ended) {
        return free.clear();
      }
      free.setCurrent(side);
      const ready = both && readied === next?.key ? {positionMs: spare.positionMs(), rate: other.rate()} : null;
      free.set(side, {positionMs: deck.positionMs(), rate: step.rate(), running: playing, used: true});
      if (ready !== null) free.set(1 - side, {...ready, running: false, used: false});
      for (const one of output.platters!) one.keepPitch(keepPitch);
      clearSpare();
      deck.close();
      active = true;
      fader = side;
      output.decks.forEach((one) => one.fade(1, 1, 0));
      openFader();
      step.reset();
    });
  }

  /** The players take over again. The song that counts as playing is on `deck`. */
  const freeDone = (): void => {
    leaving = null;
    active = false;
    free?.clear();
    output.decks.forEach((one) => one.gate(true));
    spare.close();
    spare.fade(0, 0, 0);
    deck.fade(1, 1, 0);
    [started, leading, readied, plan, mixing, fadingUntil] = [false, false, '', null, null, 0];
    other.reset();
    fader = sideOf(deck);
    hand = mode !== 'auto' && !once;
    goodAt = now();
  };
  const freeSide = (): number => {
    const side = free!.current();
    [deck, spare] = [output.decks[side], output.decks[1 - side]];
    return side;
  };
  const leaveAtOnce = (): void => {
    if (!active) return;
    freeSide();
    mixAfter = false;
    once = false;
    deck.close();
    freeDone();
    step.reset();
  };

  /** Auto DJ takes over: the loud song moves to a player without a gap, and the other one fades away. */
  const leaveFree = (): void => {
    if (!active || leaving !== null || free === null) return;
    const side = freeSide();
    const item = free.view(side).item;
    if (item === null || exactOf(item) === '') return leaveAtOnce();
    free.release(side);
    free.cueUp(side);
    const {positionMs, rate, running} = free.view(side);
    deck.gate(false);
    deck.open(exactOf(item), positionMs);
    deck.speed(rate);
    step.reset();
    step.turn(deck, rate);
    exact = true;
    waitingAt = null;
    leaving = {since: now(), jumpedAt: now(), close: 0};
    if (!running) return leftFree();
    deck.fade(openLoud(fader)[side], 1, HAND_BACK_MS);
    spare.fade(openLoud(fader)[1 - side], 0, HAND_BACK_MS);
    deck.play().catch(() => undefined);
  };
  const leftFree = (): void => {
    const again = mixAfter;
    mixAfter = false;
    const {positionMs, running} = free!.view(sideOf(deck));
    playing = running;
    if (!running) {
      deck.pause();
      deck.seek(positionMs);
    }
    freeDone();
    step.release(deck, now());
    if (again) mixNow();
  };
  const tickLeaving = (at: NonNullable<typeof leaving>): void => {
    const {positionMs, running, rate} = free!.view(sideOf(deck));
    if (!running) return leftFree();
    const off = positionMs - deck.positionMs();
    const spent = now() - at.since;
    if (deck.ready() && Math.abs(off) > JUMP_MS && now() - at.jumpedAt > 500) {
      at.jumpedAt = now();
      deck.seek(positionMs + 40);
    } else {
      deck.speed(rate * (1 + Math.max(-0.3, Math.min(0.3, off / 200))));
    }
    at.close = Math.abs(off) < CLOSE_MS ? at.close + 1 : 0;
    if ((at.close >= 2 && spent > HAND_BACK_MS) || spent > MOST_LEAVING_MS) {
      deck.speed(rate);
      leftFree();
    }
  };

  function tickFree(): void {
    if (free === null) return;
    const want = free.wants().filter((item) => item.durationMs <= MOST_FREE_MS);
    files.want(want, output.decks.map((one) => one.src()));
    for (const item of want) shapeOf(item);
    shapes?.keep(want.map((item) => item.url), output.decks.map((one) => one.src()));
    if (leaving !== null) return tickLeaving(leaving);
    if (mode !== 'free') return leaveFree();
    free.tick();
    const {item} = free.view(free.current());
    const at = items.findIndex((one) => one.key === item?.key);
    if (at >= 0) index = at;
    ended = free.over();
    playing = free.running();
    const long = items[index + 1];
    if (long !== undefined && long.durationMs > MOST_FREE_MS && !told.has(long.key)) {
      told.add(long.key);
      d.onTooLong?.(long);
    }
  }

  function setMode(to: Mode): void {
    if (to === mode) return;
    mode = to;
    once = false;
    mixAfter = false;
    if (active) {
      if (to !== 'free' || leaving === null) return;
      // Changed their mind half way.
      leaving = null;
      output.decks.forEach((one) => {
        one.close();
        one.gate(true);
        one.fade(1, 1, 0);
      });
      return openFader();
    }
    touchedAt = now();
    setHand(to !== 'auto');
  }

  function tick(): void {
    const item = items[index];
    if (active) return tickFree();
    if (item === undefined || ended) return;
    if (error !== '') {
      if (playing && error !== NO_FORMAT && now() - errorAt > RETRY_MS) comeBack();
      return;
    }
    if (isFailed(item.key) || !canPlay(item.codec, item.container)) {
      failed = failed.filter((one) => one.key !== item.key);
      return fail(NO_FORMAT);
    }
    getFiles();
    readiedItem();
    if (waitingAt !== null) {
      const file = files.look(item.url);
      if (file !== undefined && file.error !== '') return fail(file.error);
      if (file?.trouble && playing && now() - goodAt > GIVE_UP_MS) return fail('The server is not answering.');
      if (!file?.trouble) goodAt = now();
      return openCurrent(item);
    }
    if (hasSound() || !playing) goodAt = now();
    else if (now() - goodAt > SLOW_MS) return fetchWhole(deck.positionMs());
    if (fadingUntil > 0) {
      if (mixing !== null && playing) step.hold(spare, deck, mixing, true);
      if (now() < fadingUntil) return;
      clearSpare();
    }
    if (!held && !started && skipSilence()) return;
    if (!hand && mode !== 'auto' && !once && !held) setHand(true);
    if (hand && mode === 'auto' && now() - touchedAt > IDLE_MS && (!started || spareLoud() < 0.05) && endOf() - deck.positionMs() < mostMix() + PRELOAD_MS + LEAD_MS) {
      setHand(false);
    }
    if (hand && mode === 'free') enterFree();
    if (hand && mode === 'turns' && !started) step.ease(deck, now());
    if (hand) return prepareByHand();
    if (held) return;
    if (!leading) step.ease(deck, now());
    prepareNext();
  }
  setInterval(tick, TICK_MS);

  const stateOf = (): EngineStatus['state'] => {
    if (items[index] === undefined) return 'idle';
    if (active) return ended ? 'ended' : free!.view(free!.current()).running ? 'playing' : free!.running() ? 'loading' : 'paused';
    if (error !== '') return 'error';
    if (ended) return 'ended';
    if (!playing) return 'paused';
    if (waitingAt !== null) return whole || files.look(items[index].url)?.trouble ? 'reconnecting' : 'loading';
    return hasSound() ? 'playing' : 'loading';
  };

  const status = (): EngineStatus => {
    const item = items[index];
    if (active && item !== undefined) {
      const {positionMs, durationMs} = free!.view(free!.current());
      return {state: stateOf(), key: item.key, positionMs, durationMs, bufferedMs: durationMs, failed: failed.slice(), error, underruns: 0};
    }
    return {
      state: stateOf(),
      key: item?.key ?? '',
      positionMs: item === undefined ? 0 : (waitingAt ?? deck.positionMs()),
      durationMs: item === undefined ? 0 : lengthOf(),
      bufferedMs: item === undefined ? 0 : waitingAt ?? deck.bufferedMs(),
      failed: failed.slice(),
      error,
      underruns: 0,
    };
  };

  function mixNow(): boolean {
    if (active) {
      if (nextIndex() < 0 || !playing || options.repeat === 'one') return false;
      once = true;
      mixAfter = true;
      leaveFree();
      return true;
    }
    const item = items[nextIndex()];
    if (item === undefined || !playing || waitingAt !== null || options.repeat === 'one' || fadingUntil > 0 || started) return false;
    // One press does the whole mix, so the hands are off again.
    once = mode !== 'auto';
    setHand(false);
    if (early !== null || leading) return true;
    const at = deck.positionMs();
    const shape = shapeOf(items[index]);
    const bar = 4 * ((shape && beatNear(shape, at)?.everyMs) || 500);
    const natural = endOf();
    // Room for the silent run-in, a whole bar to wait for, and the mix.
    early = at + LEAD_MS + ASKED_WAIT_MS + bar + ASKED_MIX_MS;
    const beats = early < natural ? planFor(item) : null;
    if (beats === null) early = at + ASKED_WAIT_MS + ASKED_PLAIN_MS;
    if (early >= natural) early = null;
    return true;
  }

  const heard = new Uint8Array(BINS);
  const unused = new Uint8Array(BINS);
  return {
    load(next, at, positionMs, play) {
      leaveAtOnce();
      items = next.slice();
      playing = play;
      failed = items
        .filter((item) => !canPlay(item.codec, item.container))
        .map((item) => ({key: item.key, error: NO_FORMAT}));
      go(at, positionMs);
    },
    update(next) {
      const key = items[index]?.key;
      items = next.slice();
      if (key === undefined) return;
      if (active) {
        free!.queueChanged();
        index = items.findIndex((item) => item.key === free!.view(free!.current()).item?.key);
        if (index >= 0) return;
        leaveAtOnce();
      }
      index = items.findIndex((item) => item.key === key);
      if (index < 0) {
        clearSpare();
        deck.close();
      }
    },
    play() {
      if (items[index] === undefined) return;
      playing = true;
      if (active) {
        ended = false;
        output.wake();
        return free!.resume();
      }
      if (error !== '') return comeBack();
      if (ended) return go(index, 0);
      goodAt = now();
      if (waitingAt === null) start();
      if (fadingUntil > 0) clearSpare();
      if (started) spare.play().catch(() => undefined);
    },
    pause() {
      playing = false;
      if (active) return free!.halt();
      deck.pause();
      if (started) spare.pause();
      // The end of a mix is not worth picking up again.
      if (fadingUntil > 0) {
        clearSpare();
        deck.fade(1, 1, 0);
      }
    },
    stop() {
      leaveAtOnce();
      letGo();
      playing = false;
      ended = false;
      error = '';
      index = -1;
      waitingAt = null;
      clearSpare();
      deck.close();
      files.want([], []);
    },
    seek(positionMs) {
      if (items[index] === undefined) return;
      if (active) return free!.seek(free!.current(), positionMs);
      if (ended || error !== '') return go(index, positionMs);
      if (waitingAt !== null) waitingAt = positionMs;
      else if (!seekTo(positionMs)) fetchWhole(positionMs);
      goodAt = now();
    },
    jump(key) {
      const at = items.findIndex((item) => item.key === key);
      if (at < 0) return;
      failed = failed.filter((one) => one.key !== key);
      leaveAtOnce();
      go(at, 0);
    },
    setOptions(next) {
      options = next;
    },
    status,
    mixNow,
    changing: () => early !== null || mixAfter,
    hand: () => hand,
    setReadyEarly(on) {
      readyEarly = on;
    },
    setHand,
    mode: () => mode,
    setMode,
    put(side, key) {
      const item = items.find((one) => one.key === key);
      if (!active || leaving !== null || item === undefined) return false;
      if (item.durationMs > MOST_FREE_MS) {
        d.onTooLong?.(item);
        return true;
      }
      return free!.load(side, item);
    },
    free: () => (active && leaving === null ? free : null),
    decks() {
      if (active) {
        return [0, 1].map((side): DeckNow => {
          const v = free!.view(side);
          return {
            key: v.item?.key ?? '', url: v.item?.url ?? '', positionMs: v.positionMs, durationMs: v.durationMs, running: v.running, rate: v.rate,
            current: side === free!.current(), beat: v.beat,
          };
        }) as [DeckNow, DeckNow];
      }
      const view = (one: Deck): DeckNow => {
        const current = one === deck;
        // The end of a mix still belongs to the old song, which is no longer on show.
        const item = current ? items[index] : readiedItem();
        if (item === undefined) {
          return {key: '', url: '', positionMs: 0, durationMs: 0, running: false, rate: 1, current, beat: null};
        }
        const shape = shapeOf(item);
        const positionMs = current ? (waitingAt ?? deck.positionMs()) : spare.positionMs();
        return {
          key: item.key,
          url: item.url,
          positionMs,
          durationMs: one.durationMs() || item.durationMs,
          running: playing && (current ? !ended : started || leading),
          rate: (current ? step : other).rate(),
          current,
          beat: shape ? beatNear(shape, positionMs) : null,
        };
      };
      return [view(output.decks[0]), view(output.decks[1])];
    },
    run(on) {
      if (active) {
        const side = 1 - free!.current();
        if (on) return free!.play(side);
        free!.pause(side);
        return true;
      }
      grab();
      if (fadingUntil > 0 || readied === '' || !playing || !spare.ready()) return false;
      if (on === started) return true;
      if (on) {
        started = true;
        // Heard only as far as the fader lets it.
        spare.fade(0, 0, 0);
        spare.loud(spareLoud());
        if (sync) intoStep(4);
        spare.play().catch(() => undefined);
      } else {
        started = false;
        spare.loud(0);
        spare.pause();
        fader = sideOf(deck);
        deck.loud(1);
      }
      return true;
    },
    cue(ms) {
      if (active) return free!.seek(1 - free!.current(), ms);
      grab();
      if (fadingUntil > 0 || readied === '') return;
      spare.seek(Math.max(0, ms));
      readiedAt = ms;
      if (started && sync) intoStep(1);
    },
    jumpTo(side, ms) {
      if (active) return free!.view(side).running ? free!.jump(side, ms) : free!.seek(side, ms);
      if (output.decks[side] !== deck) return this.cue(ms);
      const shape = shapeOf(items[index]);
      const at = deck.positionMs();
      const [here, there] = shape ? [beatNear(shape, at), beatNear(shape, ms)] : [null, null];
      const to = playing && here && there ? inStep(at, here, ms, there, 1) : ms;
      if (hand && started) seekTo(to);
      else this.seek(to);
      if (started && sync) intoStep(1);
    },
    fader: () => fader,
    setFader(at) {
      const to = Math.min(1, Math.max(0, at));
      if (active) {
        if (leaving !== null) return false;
        fader = to;
        openFader();
        return true;
      }
      if (!started && ((mode === 'auto' && now() - arrivedAt < ARRIVED_MS) || (!hand && Math.abs(to - sideOf(deck)) <= 1 - OVER))) return true;
      grab();
      if (fadingUntil > 0) return false;
      if (!started && Math.abs(to - sideOf(deck)) > 1 - OVER && !this.run(true)) return false;
      fader = to;
      const loud = faderLoud(to);
      output.decks.forEach((one, side) => (one === deck || started) && one.loud(loud[side]));
      if (started && Math.abs(to - sideOf(spare)) <= 1 - OVER) takeOver(50);
      return true;
    },
    setTempo(side, rate) {
      if (active) return free!.tempo(side, rate);
      grab();
      if (fadingUntil > 0) return;
      const to = Math.min(1.5, Math.max(0.5, rate));
      if (output.decks[side] === deck) {
        step.turn(deck, to);
      } else if (readied !== '') {
        sync = false;
        other.turn(spare, to);
      }
    },
    setSync(on) {
      if (active) return free!.setSync(1 - free!.current(), on);
      grab();
      sync = on;
      if (!on) return true;
      if (pair() === null) {
        sync = false;
        return false;
      }
      if (started) intoStep(1);
      return true;
    },
    synced: () => (active ? free!.view(1 - free!.current()).sync : sync && pair() !== null),
    setKeepPitch(on) {
      keepPitch = on;
      for (const one of output.decks) one.keepPitch(hand && on);
      for (const one of output.platters ?? []) one.keepPitch(on);
    },
    grid() {
      const shape = items[index] === undefined || waitingAt !== null ? null : shapeOf(items[index]);
      const at = active ? free!.view(free!.current()).positionMs : deck.positionMs();
      const beat = shape ? beatNear(shape, at) : null;
      if (beat === null) return null;
      const rate = active ? free!.view(free!.current()).rate : step.rate();
      const until = (every: number): number => (every - ((((at - beat.atMs) % every) + every) % every)) / rate;
      return {everyMs: beat.everyMs / rate, toBeatMs: until(beat.everyMs), toBarMs: until(beat.everyMs * 4)};
    },
    loopFrom() {
      if (active || items[index] === undefined || waitingAt !== null || !playing || fadingUntil > 0) return null;
      const src = exactOf(items[index]);
      return src !== '' ? {src, positionMs: deck.positionMs(), rate: step.rate(), side: sideOf(deck)} : null;
    },
    grabFrom(which) {
      if (leaving !== null) return null;
      const side = which ?? (active ? free!.current() : sideOf(deck));
      const {key, positionMs, beat} = this.decks()[side];
      const item = items.find((one) => one.key === key);
      const src = item === undefined ? '' : exactOf(item);
      if (item === undefined || src === '') return null;
      const loop = active ? free!.view(side).loop : null;
      return {key, src, positionMs, beat, gainDb: item.gainDb, loop: loop?.on ? {fromMs: loop.fromMs, toMs: loop.toMs} : null};
    },
    pace: () => (active ? free!.view(free!.current()).rate : step.rate()),
    hold() {
      if (active) return;
      if (leading) clearSpare();
      early = null;
      offMs = 0;
      held = true;
    },
    held: () => held,
    follow(ms, rate, steady) {
      if (!held || !playing) return;
      offMs = ms - deck.positionMs();
      if (Math.abs(offMs) > JUMP_MS) {
        deck.speed(rate);
        deck.seek(ms);
        // At the very end of the file the player has stopped by itself.
        deck.play().catch(() => undefined);
        return;
      }
      const pull = steady || Math.abs(offMs) < NEAR_MS ? 0 : Math.max(-MOST_PULL, Math.min(MOST_PULL, offMs / PULL_MS));
      deck.speed(rate * (1 + pull));
    },
    letGo() {
      if (!held) return;
      letGo();
      // The repeated part was the last of the file, and its end came while nobody listened.
      if (playing && deck.durationMs() > 0 && deck.positionMs() >= deck.durationMs() - 30) songEnded(true);
    },
    leftMs: () => (active ? Math.max(0, lengthOf() - status().positionMs) : waitingAt === null ? Math.max(0, endOf() - deck.positionMs()) : lengthOf() - waitingAt),
    levels() {
      output.hear(unused, heard);
      return Array.from({length: 16}, (_, i) => heard[Math.floor(1 + (i / 16) ** 2 * 400)] / 255);
    },
    canPlay,
    keepAwake(on) {
      awake ??= createAwake();
      awake(on);
    },
    diagnostics: () => `Browser sound: ${stateOf()}, ${failed.length} failed.`,
    mark: () => undefined,
    beat: () => undefined,
    pauseBeats: () => undefined,
    stats: () => ({...noStats, state: stateOf(), codec: items[index]?.codec ?? '', decoder: 'browser'}),
    previousRun: () => null,
    cleanExit: () => undefined,
  };
}
