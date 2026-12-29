import {createStore, type Store} from '../store/store';
import {EFFECTS, type Effect, type Rack} from './rack';
import type {WebEngine} from './webEngine';

/** Pressed, but waiting for the beat; or happening. */
export type Lamp = 'off' | 'waiting' | 'on';
export type DjState = Record<Effect | 'mix' | 'loop', Lamp>;

export interface Performer {
  state: Store<DjState>;
  /** On, or off again, on the beat. */
  press(effect: Effect): void;
  /** False when there is no next song. */
  mixNow(): boolean;
  /**
   * Repeats this many beats, or ends the loop. False when this song cannot be repeated on the beat.
   * The song waits, and goes on right behind the part that was first repeated. With `slip` it runs on
   * unheard instead, and is as far along afterwards as if nothing had happened.
   */
  loop(beats: number, slip?: boolean): Promise<boolean>;
  /** Makes the loop that is running this many beats long. */
  resize(beats: number): Promise<boolean>;
  /** Marks where a loop of any length starts, and starts it from there to here. */
  loopIn(): boolean;
  loopOut(): Promise<boolean>;
  /** The length of the loop in beats, or null without one; and whether its start is marked. */
  looping: Store<{beats: number | null; marked: boolean}>;
  /** Plain music again, at once. */
  reset(): void;
}

export interface PerformerDeps {
  rack: Pick<Rack, 'turn' | 'reset'>;
  /** The audio clock, in seconds. */
  clock(): number;
  engine: Pick<WebEngine, 'grid' | 'mixNow' | 'changing' | 'loopFrom' | 'status' | 'pace' | 'hold' | 'held' | 'follow' | 'letGo'>;
  loops: {
    cut(src: string, fromMs: number, lengthMs: number): Promise<AudioBuffer | null>;
    start(part: AudioBuffer, at: number, rate: number, side: number, offsetS?: number): void;
    stop(at: number): void;
    speed(rate: number, at: number): void;
  };
}

const PLAIN: DjState = {
  ...(Object.fromEntries(EFFECTS.map((one) => [one, 'off'])) as Record<Effect, Lamp>), mix: 'off', loop: 'off',
};
/** The pace for songs without a steady beat. */
const NO_BEAT_MS = 500;
/** Cutting a part out takes a moment. */
const CUT_MS = 250;
/** The audio clock runs on while a loop is handed over. */
const READY_S = 0.02;
/** After this long nobody expects the loop any more. */
const MOST_LATE_MS = 2000;
const LOOK_MS = 100;
const SHORTEST_LOOP_MS = 60;
const LONGEST_LOOP_MS = 60_000;
const FOLLOW_MS = 25;
/** A player that jumped needs this long to be exactly on the beat again. */
const SETTLE_S = 0.4;
/** The waiting song jumps back no more often than this, however short the loop is. */
const LEAST_ROUND_S = 0.9;
const STEADY_S = 0.08;
/** Two moments closer than this are the same one. */
const SAME_S = 0.001;

/** A running loop. Lengths are in ms of the song, moments in seconds of the audio clock. */
interface Loop {
  slip: boolean;
  key: string;
  src: string;
  side: number;
  rate: number;
  fromMs: number;
  everyMs: number;
  /** 0 until the first part is cut out. */
  ms: number;
  /** The longest it has been: the song goes on behind this, also when the loop was made shorter since. */
  hookMs: number;
  /** When a round began, and when a beat did. */
  at: number;
  beatAt: number;
  /** When the part that was cut last comes in. */
  startAt: number;
  /** When the song went quiet. */
  quietAt: number;
  /** From then on the waiting song is in its place. */
  settledAt: number;
  leaving: number | null;
}

/** Puts what somebody presses on the next beat. All times go by the audio clock; the timers here only move the lamps. */
export function createPerformer(d: PerformerDeps): Performer {
  const state = createStore<DjState>(PLAIN);
  const looping = createStore<{beats: number | null; marked: boolean}>({beats: null, marked: false});
  const timers: Partial<Record<Effect | 'loop', ReturnType<typeof setTimeout>>> = {};
  const lamp = (name: Effect | 'loop', to: 'on' | 'off', waitMs: number): void => {
    clearTimeout(timers[name]);
    state.set({[name]: 'waiting'});
    timers[name] = setTimeout(() => state.set({[name]: to}), waitMs);
  };
  const active: Record<Effect, boolean> = Object.fromEntries(EFFECTS.map((one) => [one, false])) as Record<Effect, boolean>;
  let now: Loop | null = null;
  let follower: ReturnType<typeof setInterval> | undefined;
  let mark: {key: string; ms: number} | null = null;
  /** Goes up with each loop, so a part that was cut too late is left out. */
  let turn = 0;
  let mixing = false;

  /** Over, with the song heard again. */
  const finish = (): void => {
    turn += 1;
    now = null;
    clearInterval(follower);
    d.engine.letGo();
    looping.set({beats: null});
  };
  const endAtOnce = (): void => {
    d.loops.stop(d.clock());
    finish();
    clearTimeout(timers.loop);
    state.set({loop: 'off'});
  };
  /** The moments at which the waiting song may come back in, always on a beat. */
  const seams = (one: Loop): {from: number; every: number; round: number} => {
    const every = Math.max(one.ms, one.everyMs) / one.rate / 1000;
    return {from: one.ms < one.everyMs ? one.beatAt : one.at, every, round: every * Math.ceil(LEAST_ROUND_S / every - SAME_S)};
  };
  const upTo = (at: number, from: number, every: number): number => from + Math.ceil((at - from) / every - SAME_S) * every;
  const exitOf = (one: Loop): number => {
    const t = d.clock();
    // Out at the seam, where the song underneath is at the same spot of the beat.
    if (one.slip) return Math.max(one.startAt, upTo(t, one.at, one.ms / one.rate / 1000));
    const {from, every, round} = seams(one);
    const soonest = Math.max(t, one.startAt, one.quietAt + SAME_S * 10);
    const planned = upTo(soonest, from, round);
    const led = upTo(Math.max(soonest, t + SETTLE_S), from, every);
    return planned >= one.settledAt ? Math.min(planned, led) : led;
  };
  /** The song waits by running up to the end of the hook over and over, so it can be let in at any seam. */
  const follow = (one: Loop, t: number): void => {
    if (one.slip || one.ms === 0 || t < one.quietAt) return;
    const {from, round} = seams(one);
    const next = one.leaving ?? from + (Math.floor((t - from) / round) + 1) * round;
    const hookMs = Math.max(one.hookMs, one.everyMs);
    d.engine.follow(Math.max(0, one.fromMs + hookMs - (next - t) * one.rate * 1000), one.rate, next - t < STEADY_S);
  };
  /** Somebody turned the speed: the loop goes along, from this moment on. */
  const keepPace = (one: Loop, t: number): void => {
    const pace = d.engine.pace();
    if (pace === one.rate || one.ms === 0 || one.leaving !== null || t < one.startAt) return;
    const by = one.rate / pace;
    one.at = t - (t - one.at) * by;
    one.beatAt = t - (t - one.beatAt) * by;
    one.rate = pace;
    d.loops.speed(pace, t);
  };
  const look = (): void => {
    const one = now;
    if (one === null) return;
    const {key, state: phase} = d.engine.status();
    if (key !== one.key || phase === 'paused' || (!one.slip && !d.engine.held())) return endAtOnce();
    const t = d.clock();
    if (one.leaving !== null && t >= one.leaving) return finish();
    keepPace(one, t);
    follow(one, t);
  };
  /** Lets the song back in at the next seam. */
  const leave = (one: Loop): void => {
    if (one.leaving !== null) return;
    if (one.ms === 0) return endAtOnce();
    turn += 1;
    one.leaving = exitOf(one);
    d.loops.stop(one.leaving);
    looping.set({beats: null});
    lamp('loop', 'off', Math.max(0, (one.leaving - d.clock()) * 1000));
    look();
  };
  /** Cuts the part out and starts it at `planned`, `plannedOffsetMs` after its beginning. */
  const run = async (one: Loop, ms: number, planned: number, plannedOffsetMs = 0): Promise<boolean> => {
    const mine = ++turn;
    const part = await d.loops.cut(one.src, one.fromMs, ms).catch(() => null);
    if (mine !== turn) return true;
    if (part === null || (d.clock() - planned) * 1000 > MOST_LATE_MS) return false;
    // A busy computer can be late. Then it comes in a beat later, at the spot where it would have been.
    const everyS = one.everyMs / one.rate / 1000;
    const late = Math.max(0, Math.ceil((d.clock() + READY_S - planned) / everyS));
    const at = planned + late * everyS;
    const offsetMs = (plannedOffsetMs + late * one.everyMs) % ms;
    const first = one.ms === 0;
    one.ms = ms;
    one.hookMs = Math.max(one.hookMs, ms);
    one.at = at - offsetMs / one.rate / 1000;
    one.startAt = at;
    if (first) {
      one.beatAt = one.at;
      one.quietAt = at;
    }
    // In its first round the song is where it should be by itself.
    const itself = first && offsetMs === 0 && ms / one.rate / 1000 >= LEAST_ROUND_S;
    one.settledAt = itself ? 0 : Math.max(d.clock(), one.quietAt) + SETTLE_S;
    looping.set({beats: ms / one.everyMs});
    d.loops.start(part, at, one.rate, one.side, offsetMs / 1000);
    lamp('loop', 'on', Math.max(0, (at - d.clock()) * 1000));
    return true;
  };
  const begin = async (
    song: {src: string; rate: number; side: number}, slip: boolean, fromMs: number, everyMs: number, ms: number, at: number, offsetMs = 0,
  ): Promise<boolean> => {
    const {src, rate, side} = song;
    now = {
      slip, key: d.engine.status().key, src, side, rate, fromMs, everyMs,
      ms: 0, hookMs: 0, at, beatAt: at, startAt: at, quietAt: at, settledAt: 0, leaving: null,
    };
    if (!slip) d.engine.hold();
    clearInterval(follower);
    follower = setInterval(look, FOLLOW_MS);
    (follower as {unref?(): void}).unref?.();
    clearTimeout(timers.loop);
    state.set({loop: 'waiting'});
    if (await run(now, ms, at, offsetMs)) return true;
    finish();
    state.set({loop: 'off'});
    return false;
  };
  const watch = setInterval(() => {
    const {key} = d.engine.status();
    if (mixing && !d.engine.changing()) {
      mixing = false;
      state.set({mix: 'off'});
    }
    if (mark !== null && key !== mark.key) {
      mark = null;
      looping.set({marked: false});
    }
  }, LOOK_MS);
  (watch as {unref?(): void}).unref?.();

  return {
    state,
    looping,
    press(effect) {
      const on = !active[effect];
      active[effect] = on;
      const grid = d.engine.grid();
      // Letting go of a build-up is the drop: that belongs on the first beat of a bar.
      const waitMs = grid === null ? 0 : effect === 'build' && !on ? grid.toBarMs : grid.toBeatMs;
      d.rack.turn(effect, on, d.clock() + waitMs / 1000, grid?.everyMs ?? NO_BEAT_MS);
      lamp(effect, on ? 'on' : 'off', waitMs);
    },
    mixNow() {
      if (!d.engine.mixNow()) return false;
      mixing = true;
      state.set({mix: 'waiting'});
      // The mix needs the song to go on.
      if (now !== null && !now.slip) leave(now);
      return true;
    },
    async loop(beats, slip = false) {
      if (now !== null) {
        leave(now);
        return true;
      }
      const grid = d.engine.grid();
      const song = d.engine.loopFrom();
      if (grid === null || song === null) return false;
      let waitMs = grid.toBeatMs;
      while (waitMs < CUT_MS) waitMs += grid.everyMs;
      const everyMs = grid.everyMs * song.rate;
      return begin(song, slip, song.positionMs + waitMs * song.rate, everyMs, beats * everyMs, d.clock() + waitMs / 1000);
    },
    async resize(beats) {
      const one = now;
      if (one === null || one.ms === 0 || one.leaving !== null) return false;
      const ms = beats * one.everyMs;
      if (ms < SHORTEST_LOOP_MS || ms > LONGEST_LOOP_MS) return false;
      const every = Math.min(ms, one.ms) / one.rate / 1000;
      const rounds = Math.max(0, Math.ceil((d.clock() + CUT_MS / 1000 - one.at) / every));
      // A longer loop plays on into the new part first.
      return run(one, ms, one.at + rounds * every, ms > one.ms ? one.ms : 0);
    },
    loopIn() {
      const song = d.engine.loopFrom();
      if (song === null) return false;
      mark = {key: d.engine.status().key, ms: song.positionMs};
      looping.set({marked: true});
      return true;
    },
    async loopOut() {
      const song = d.engine.loopFrom();
      if (song === null || mark === null || now !== null) return false;
      const grid = d.engine.grid();
      const pressed = song.positionMs - mark.ms;
      const beatMs = grid === null ? null : grid.everyMs * song.rate;
      // Nobody presses exactly on time, so with a beat it becomes whole beats, or halves of one.
      const ms = beatMs === null ? pressed : Math.max(1, Math.round((pressed / beatMs) * 2)) * (beatMs / 2);
      if (pressed <= 0 || ms < SHORTEST_LOOP_MS || ms > LONGEST_LOOP_MS) return false;
      return begin(song, false, mark.ms, beatMs ?? ms, ms, d.clock() + CUT_MS / 1000, (pressed + CUT_MS * song.rate) % ms);
    },
    reset() {
      d.rack.reset(d.clock());
      endAtOnce();
      for (const effect of EFFECTS) active[effect] = false;
      for (const timer of Object.values(timers)) clearTimeout(timer);
      state.set({...PLAIN, mix: state.get().mix});
    },
  };
}
