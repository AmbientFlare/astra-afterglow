import type {Blobs} from '../store/blobs';
import {PAD_COLORS} from '../store/djSettings';
import {createStore, type Store} from '../store/store';
import type {Ask} from './askWorker';
import type {Lamp} from './performer';
import type {Beat} from './shape';
import {toWav} from './wav';
import type {Grid} from './webEngine';

export const GRABS = 8;
/** Over the song, instead of it, or instead of it with soft ends. */
export type How = 'over' | 'swap' | 'fade';

/** A piece of a song on a pad. */
export interface Grab {
  slot: number;
  name: string;
  color: string;
  /** 0..1 */
  volume: number;
  how: How;
  beats: number;
  /** The length of a beat in the piece. 0 when its song had none. */
  everyMs: number;
  /** Where in a bar of four it starts, in beats. */
  phase: number;
  /** What made its song as loud as the others. */
  gain: number;
  wav: Blob;
}

/** What a deck can give. */
export interface GrabSource {
  key: string;
  src: string;
  positionMs: number;
  beat: Beat | null;
  gainDb: number;
  loop: {fromMs: number; toMs: number} | null;
}

/** A piece that sounds, or is about to. Times are seconds of the audio clock. */
export interface Voice {
  stop(at: number): void;
  speed(rate: number, at: number, end: number): void;
}
export interface GrabSound {
  decode(file: Blob): Promise<AudioBuffer>;
  cut(src: string, fromMs: number, lengthMs: number): Promise<AudioBuffer | null>;
  make(channels: Float32Array<ArrayBuffer>[], rate: number): AudioBuffer;
  play(sound: AudioBuffer, at: number, volume: number, rate: number, easeS: number): Voice;
  /** The songs go quiet from one moment to another. A new call replaces the last. */
  hush(from: number, to: number, easeS: number): void;
}

/** The songs' own volume, which a piece can take away for a while. */
export function createGrabSound(ac: BaseAudioContext, out: AudioNode, songs: AudioParam, cut: GrabSound['cut']): GrabSound {
  const END_S = 0.005;
  return {
    cut,
    decode: async (file) => ac.decodeAudioData(await file.arrayBuffer()),
    make(channels, rate) {
      const made = ac.createBuffer(channels.length, channels[0].length, rate);
      channels.forEach((one, i) => made.copyToChannel(one, i));
      return made;
    },
    play(sound, at, volume, rate, easeS) {
      const from = ac.createBufferSource();
      const loud = ac.createGain();
      const {gain} = loud;
      from.buffer = sound;
      from.playbackRate.value = rate;
      from.connect(loud).connect(out);
      from.onended = () => loud.disconnect();
      gain.value = 0;
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(volume, at + Math.max(0.002, easeS));
      const close = (end: number): void => {
        const last = Math.max(END_S, easeS);
        gain.setValueAtTime(volume, end - last);
        gain.linearRampToValueAtTime(0, end);
      };
      let fading = at + sound.duration / rate - Math.max(END_S, easeS);
      close(at + sound.duration / rate);
      from.start(at);
      return {
        stop(end) {
          // `loud` may be anywhere in a fade, so it goes down from wherever it is.
          gain.cancelScheduledValues(end);
          gain.setTargetAtTime(0, end, 0.004);
          from.stop(end + 0.04);
        },
        speed(to, now, end) {
          from.playbackRate.setValueAtTime(to, now);
          if (now >= fading - 0.05 || now < at + easeS) return;
          gain.cancelScheduledValues(now);
          gain.setValueAtTime(volume, now);
          fading = end - Math.max(END_S, easeS);
          close(end);
        },
      };
    },
    hush(from, to, easeS) {
      const now = ac.currentTime;
      songs.cancelScheduledValues(now);
      if (to > now) songs.setTargetAtTime(0, Math.max(now, from), easeS);
      songs.setTargetAtTime(1, Math.max(now, to), easeS);
    },
  };
}

export type Grabbed = {slot: number; beats: number; less: boolean; saved: boolean} | 'nothing' | 'short' | 'full' | 'failed';
export interface GrabBox {
  lamps: Store<{pads: Lamp[]}>;
  list: Store<{grabs: Array<Grab | null>}>;
  /** Puts the last beats of a deck on a pad: the first empty one unless told. null is the deck that plays. */
  grab(side: number | null, beats: number, slot?: number): Promise<Grabbed>;
  /** False when the piece cannot be played. */
  hit(slot: number): Promise<boolean>;
  change(slot: number, patch: Partial<Pick<Grab, 'name' | 'color' | 'volume' | 'how'>>): Promise<void>;
  remove(slot: number): Promise<void>;
  stop(): void;
}
export interface GrabBoxDeps {
  sound: GrabSound;
  ask: Ask;
  blobs: Pick<Blobs, 'all' | 'put' | 'remove'>;
  clock(): number;
  grid(): Grid | null;
  playing(): boolean;
  /** The songs change their pitch with their speed. Then a piece does so too, or it would not fit its own song. */
  keepPitch(): boolean;
  from(side: number | null): GrabSource | null;
  title(key: string): string;
}

/** Somebody who presses just before the beat means that beat. */
const EARLY = 0.25;
const NO_BEAT_MS = 500;
const TICK_MS = 40;
/** So much may a piece be played faster or slower without new samples. */
const BEND = 0.08;
const SAME = 0.002;
const SHORT = 4;
const mod = (a: number, b: number): number => ((a % b) + b) % b;

/** Half or double the beat still fits, and is closer to how the piece was. */
export function fold(by: number): number {
  let to = by;
  while (to > Math.SQRT2) to /= 2;
  while (to < Math.SQRT1_2) to *= 2;
  return to;
}

interface Going {
  voice: Voice;
  at: number;
  end: number;
  grab: Grab;
  /** The speed of the samples themselves, and on top of it. */
  base: number;
  rate: number;
  beatS: number;
  /** It began over a playing song, so it stops with it. */
  along: boolean;
}

export function createGrabBox(d: GrabBoxDeps): GrabBox {
  const lamps = createStore<{pads: Lamp[]}>({pads: Array<Lamp>(GRABS).fill('off')});
  const list = createStore<{grabs: Array<Grab | null>}>({grabs: Array<Grab | null>(GRABS).fill(null)});
  const sounds: Array<{plain: Promise<AudioBuffer>; by: number; bent: Promise<AudioBuffer>} | undefined> = [];
  const going: Array<Going | undefined> = [];
  /** Goes up with each press, so that a sound which was ready too late is left out. */
  const turns = Array<number>(GRABS).fill(0);
  let ticking: ReturnType<typeof setInterval> | undefined;
  let hushed = false;

  const loading = d.blobs.all<Grab>('grabs').then((saved) => {
    const {grabs} = list.get();
    list.set({grabs: grabs.map((one, i) => one ?? saved.find((old) => old.slot === i) ?? null)});
  }).catch(() => undefined);

  const put = (slot: number, grab: Grab | null): void => list.set({grabs: list.get().grabs.map((old, i) => (i === slot ? grab : old))});
  const light = (): void => {
    const t = d.clock();
    const now = lamps.get().pads;
    const pads = now.map((_, i): Lamp => (going[i] === undefined ? 'off' : t < going[i].at ? 'waiting' : 'on'));
    if (pads.some((lamp, i) => lamp !== now[i])) lamps.set({pads});
  };
  /** The songs are quiet from the first to the last piece that takes their place. */
  const hush = (): void => {
    const those = going.filter((one) => one !== undefined && one.grab.how !== 'over') as Going[];
    const t = d.clock();
    if (those.length === 0) {
      if (hushed) d.sound.hush(t, t, 0.004);
      hushed = false;
      return;
    }
    hushed = true;
    const last = those.reduce((a, b) => (b.end > a.end ? b : a));
    const soft = last.grab.how === 'fade';
    const lead = soft ? easeOf(last) : 0;
    d.sound.hush(Math.min(...those.map((one) => one.at)), last.end - lead, soft ? lead / 3 : 0.002);
  };
  const easeOf = (one: Pick<Going, 'at' | 'end' | 'beatS'>): number => Math.min(one.beatS, (one.end - one.at) / 3);
  const end = (slot: number, at: number): void => {
    const one = going[slot];
    if (one === undefined) return;
    one.voice.stop(at);
    going[slot] = undefined;
    hush();
  };
  const tick = (): void => {
    const t = d.clock();
    const grid = d.grid();
    let moved = false;
    if (!d.playing()) going.forEach((one, slot) => one?.along && end(slot, t));
    going.forEach((one, slot) => {
      if (one === undefined) return;
      if (t >= one.end) {
        going[slot] = undefined;
        // Its own end was already planned.
        if (going.every((other) => other === undefined || other.grab.how === 'over')) hushed = false;
        return;
      }
      if (grid === null || one.grab.everyMs === 0 || !one.along || t < one.at) return;
      const rate = fold(one.grab.everyMs / grid.everyMs) / one.base;
      // Another song may have come in. The piece ends as it began.
      if (Math.abs(rate / one.rate - 1) < 0.0005 || Math.abs(rate - 1) > BEND) return;
      one.end = t + ((one.end - t) * one.rate) / rate;
      one.rate = rate;
      one.voice.speed(rate, t, one.end);
      moved = moved || one.grab.how !== 'over';
    });
    if (moved) hush();
    light();
    if (going.every((one) => one === undefined)) {
      clearInterval(ticking);
      ticking = undefined;
    }
  };
  function stop(): void {
    for (let slot = 0; slot < GRABS; slot++) {
      turns[slot]++;
      end(slot, d.clock());
    }
    clearInterval(ticking);
    ticking = undefined;
    light();
  }

  const soundOf = (slot: number, grab: Grab, by: number): Promise<AudioBuffer> => {
    const kept = (sounds[slot] ??= (() => {
      const plain = d.sound.decode(grab.wav);
      return {plain, by: 1, bent: plain};
    })());
    if (by === 1) return kept.plain;
    if (kept.by !== by) {
      kept.by = by;
      kept.bent = kept.plain.then(async (plain) => {
        const channels = Array.from({length: plain.numberOfChannels}, (_, c) => plain.getChannelData(c).slice());
        const made = (await d.ask((id) => ({id, bend: channels, rate: plain.sampleRate, by}), channels.map((one) => one.buffer))) as Float32Array<ArrayBuffer>[];
        return d.sound.make(made, plain.sampleRate);
      });
    }
    return kept.bent;
  };
  /** How fast the samples must be, and how much of that is left to the player. */
  const speedFor = (grab: Grab): {base: number; rate: number} => {
    const grid = d.grid();
    if (grid === null || grab.everyMs === 0) return {base: 1, rate: 1};
    const by = fold(grab.everyMs / grid.everyMs);
    if (Math.abs(by - 1) < SAME || (!d.keepPitch() && Math.abs(by - 1) < BEND)) return {base: 1, rate: by};
    const base = Math.round(by * 200) / 200;
    return {base, rate: by / base};
  };
  const save = (grab: Grab): Promise<void> => d.blobs.put('grabs', String(grab.slot), grab);

  return {
    lamps,
    list,
    async grab(side, wanted, slot) {
      await loading;
      const from = d.from(side);
      if (from === null) return 'nothing';
      const to = slot ?? list.get().grabs.indexOf(null);
      if (to < 0) return 'full';
      const everyMs = from.beat?.everyMs ?? NO_BEAT_MS;
      let [fromMs, beats] = [0, wanted];
      if (from.loop !== null) {
        fromMs = from.loop.fromMs;
        beats = (from.loop.toMs - fromMs) / everyMs;
      } else {
        const {beat, positionMs} = from;
        const endMs = beat === null ? positionMs : beat.atMs + Math.floor((positionMs - beat.atMs) / everyMs + EARLY) * everyMs;
        while (beats >= 1 && endMs - beats * everyMs < 0) beats /= 2;
        if (beats < 1) return 'short';
        fromMs = endMs - beats * everyMs;
      }
      const part = await d.sound.cut(from.src, fromMs, beats * everyMs).catch(() => null);
      if (part === null) return 'failed';
      const channels = Array.from({length: part.numberOfChannels}, (_, c) => part.getChannelData(c));
      const size = Math.abs(beats - Math.round(beats)) < 0.01 ? Math.round(beats) : beats;
      const grab: Grab = {
        slot: to, name: `${d.title(from.key).slice(0, 18)} ${Number(size.toFixed(2))}`.trim(), color: PAD_COLORS[to], volume: 0.9, how: 'over', beats: size,
        everyMs: from.beat === null ? 0 : everyMs, phase: from.beat === null ? 0 : mod((fromMs - from.beat.atMs) / everyMs, SHORT),
        gain: 10 ** (from.gainDb / 20), wav: new Blob([toWav(channels, part.sampleRate)], {type: 'audio/wav'}),
      };
      turns[to]++;
      end(to, d.clock());
      light();
      const plain = Promise.resolve(part);
      sounds[to] = {plain, by: 1, bent: plain};
      put(to, grab);
      const saved = await save(grab).then(() => true, () => false);
      return {slot: to, beats: size, less: from.loop === null && size < wanted, saved};
    },
    async hit(slot) {
      await loading;
      const grab = list.get().grabs[slot];
      if (!grab) return false;
      const old = going[slot];
      const turn = ++turns[slot];
      // A long piece can be sent away again. Short ones are for tapping.
      if (old !== undefined && grab.beats >= SHORT && old.end - d.clock() > old.beatS) {
        end(slot, d.clock());
        light();
        return true;
      }
      const {base} = speedFor(grab);
      const sound = await soundOf(slot, grab, base).catch(() => null);
      if (turn !== turns[slot]) return true;
      if (sound === null) {
        sounds[slot] = undefined;
        return false;
      }
      const grid = d.playing() ? d.grid() : null;
      const fits = grid !== null && grab.everyMs > 0;
      const by = fits ? fold(grab.everyMs / grid.everyMs) / base : 1;
      const rate = Math.abs(by - 1) <= BEND ? by : 1;
      // A whole bar comes in at its own place in the bar, so its first beat is on the first beat.
      const waitMs = fits ? mod(grid.toBarMs + grab.phase * grid.everyMs, (grab.beats >= SHORT ? SHORT : 1) * grid.everyMs) : 0;
      const at = d.clock() + waitMs / 1000;
      const beatS = (grid?.everyMs ?? NO_BEAT_MS) / 1000;
      const one = {at, end: at + sound.duration / rate, grab, base, rate, beatS, along: grid !== null};
      if (going[slot] !== undefined && going[slot].end > at) going[slot].voice.stop(at);
      going[slot] = {...one, voice: d.sound.play(sound, at, grab.volume * grab.gain, rate, grab.how === 'fade' ? easeOf(one) : 0)};
      hush();
      light();
      ticking ??= setInterval(tick, TICK_MS);
      (ticking as {unref?(): void}).unref?.();
      return true;
    },
    async change(slot, patch) {
      const grab = list.get().grabs[slot];
      if (!grab) return;
      const next = {...grab, ...patch};
      put(slot, next);
      await save(next);
    },
    async remove(slot) {
      turns[slot]++;
      end(slot, d.clock());
      light();
      sounds[slot] = undefined;
      put(slot, null);
      await d.blobs.remove('grabs', String(slot));
    },
    stop,
  };
}
