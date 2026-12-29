import type {DjPad} from '../contracts';
import {createStore, type Store} from '../store/store';
import {MADE, madeSound, type Made} from './madeSounds';
import type {Lamp} from './performer';
import type {Grid} from './webEngine';

/** Plays short sounds at an exact moment of the audio clock. */
export interface Sampler {
  rate: number;
  hold(sound: Float32Array<ArrayBuffer>): AudioBuffer;
  decode(file: Blob): Promise<AudioBuffer>;
  /** Returns what stops it. */
  play(sound: AudioBuffer, at: number, volume: number, again: boolean): (at: number) => void;
}

export function createSampler(ac: BaseAudioContext, out: AudioNode): Sampler {
  return {
    rate: ac.sampleRate,
    hold(sound) {
      const made = ac.createBuffer(1, sound.length, ac.sampleRate);
      made.copyToChannel(sound, 0);
      return made;
    },
    decode: async (file) => ac.decodeAudioData(await file.arrayBuffer()),
    play(sound, at, volume, again) {
      const from = ac.createBufferSource();
      const loud = ac.createGain();
      from.buffer = sound;
      from.loop = again;
      loud.gain.value = volume;
      from.connect(loud).connect(out);
      from.onended = () => loud.disconnect();
      from.start(at);
      return (end) => {
        loud.gain.setTargetAtTime(0, end, 0.008);
        from.stop(end + 0.05);
      };
    },
  };
}

export interface PadBox {
  lamps: Store<{pads: Lamp[]}>;
  /** False when the sound of this pad cannot be played. */
  hit(index: number): Promise<boolean>;
  stop(): void;
}

export interface PadBoxDeps {
  sampler: Sampler;
  clock(): number;
  grid(): Grid | null;
  pads(): DjPad[];
  file(id: string): Promise<Blob | undefined>;
}

export function createPadBox(d: PadBoxDeps): PadBox {
  const lamps = createStore<{pads: Lamp[]}>({pads: d.pads().map(() => 'off')});
  const ready = new Map<string, Promise<AudioBuffer>>();
  const going: Array<{stop(at: number): void; again: boolean; endsAt: number} | undefined> = [];
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const light = (index: number, lamp: Lamp): void => {
    lamps.set({pads: lamps.get().pads.map((old, i) => (i === index ? lamp : old))});
  };
  const later = (index: number, steps: Array<[number, Lamp]>): void => {
    clearTimeout(timers[index]);
    const [first, ...rest] = steps;
    if (first === undefined) return;
    timers[index] = setTimeout(() => {
      light(index, first[1]);
      later(index, rest);
    }, Math.max(0, first[0]));
  };
  const load = async (sound: string): Promise<AudioBuffer> => {
    if (sound in MADE) return d.sampler.hold(madeSound(sound as Made, d.sampler.rate));
    const file = await d.file(sound);
    if (file === undefined) throw new Error('gone');
    return d.sampler.decode(file);
  };
  const soundOf = (sound: string): Promise<AudioBuffer> => {
    const found = ready.get(sound);
    if (found !== undefined) return found;
    // Only the sounds in use stay in memory.
    const used = d.pads().map((pad) => pad.sound);
    for (const old of ready.keys()) if (!used.includes(old)) ready.delete(old);
    const loading = load(sound);
    ready.set(sound, loading);
    loading.catch(() => ready.delete(sound));
    return loading;
  };
  const beatIn = (pad: DjPad): number => (pad.onBeat ? (d.grid()?.toBeatMs ?? 0) : 0);

  return {
    lamps,
    async hit(index) {
      const pad = d.pads()[index];
      if (pad === undefined) return false;
      const old = going[index];
      if (old?.again === true) {
        const waitMs = beatIn(pad);
        old.stop(d.clock() + waitMs / 1000);
        going[index] = undefined;
        later(index, [[waitMs, 'off']]);
        return true;
      }
      const sound = await soundOf(pad.sound).catch(() => null);
      if (sound === null) return false;
      const waitMs = beatIn(pad);
      const at = d.clock() + waitMs / 1000;
      if (old !== undefined && old.endsAt > at) old.stop(at);
      const again = pad.play === 'repeat';
      const lengthMs = sound.duration * 1000;
      going[index] = {stop: d.sampler.play(sound, at, pad.volume, again), again, endsAt: again ? Infinity : at + sound.duration};
      if (waitMs > 0) light(index, 'waiting');
      later(index, again ? [[waitMs, 'on']] : [[waitMs, 'on'], [lengthMs, 'off']]);
      return true;
    },
    stop() {
      const now = d.clock();
      going.forEach((one, index) => {
        if (one !== undefined && one.endsAt > now) one.stop(now);
        going[index] = undefined;
      });
      timers.forEach((timer) => clearTimeout(timer));
      lamps.set({pads: lamps.get().pads.map(() => 'off')});
    },
  };
}
