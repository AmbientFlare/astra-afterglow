import {createDeck, type Deck} from './deck';
import {createGrabSound, type GrabSound} from './grabBox';
import {createLooper, cut} from './looper';
import type {PerformerDeps} from './performer';
import {createSampler, type Sampler} from './padBox';
import {createPhones, type Phones} from './phones';
import {createPlatter, type Platter} from './platter';
import {createStrip, type Strip} from './strip';
import {createRack, type Rack} from './rack';

/** How many numbers one look at the sound holds, low notes first. */
export const BINS = 1024;

/** Several effects at once can get past the limiter for a moment. This keeps them from crackling. */
const HEADROOM = 0.95;

/** What the visuals see of the music. */
export interface Hearing {
  /** Fills both with the sound of this moment: one eased, one raw. */
  hear(smooth: Uint8Array<ArrayBuffer>, raw: Uint8Array<ArrayBuffer>): void;
}
export interface Output extends Hearing {
  decks: [Deck, Deck];
  rack: Rack;
  loops: PerformerDeps['loops'];
  strips: [Strip, Strip];
  /** For playing by hand. Only here where the browser can do it. */
  platters?: [Platter, Platter];
  sampler: Sampler;
  grabs: GrabSound;
  phones: Phones;
  /** The audio clock, in seconds. */
  clock(): number;
  setVolume(volume: number): void;
  /** '' is the computer's normal output. */
  useSpeakers(id: string): Promise<void>;
  /** Browsers put sound to sleep until a click. */
  wake(): void;
}

/** Both players, the effects, a limiter so boosted songs never crackle, then the volume. */
export function createOutput(ac: AudioContext = new AudioContext()): Output {
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.1;
  const volume = ac.createGain();
  // Before the volume, so that the visuals look the same when it is turned down.
  const smooth = ac.createAnalyser();
  smooth.fftSize = BINS * 2;
  smooth.smoothingTimeConstant = 0.72;
  const raw = ac.createAnalyser();
  raw.fftSize = BINS * 2;
  raw.smoothingTimeConstant = 0;
  limiter.connect(smooth);
  limiter.connect(raw);
  limiter.connect(volume);
  const rack = createRack(ac, limiter);
  // A grab can take the place of the songs for a while. The headphones hear them all the same.
  const songs = ac.createGain();
  songs.connect(rack.input);
  const side = () => {
    // The loop takes the place of the song before its loudness is set, so both are equally loud.
    const [music, level, strip] = [ac.createGain(), ac.createGain(), createStrip(ac)];
    return {deck: createDeck(ac, songs, {music, level, strip}), strip, loops: createLooper(ac, music, level), platter: () => createPlatter(ac, music)};
  };
  const [a, b] = [side(), side()];
  let looping = a.loops;
  const phones = createPhones(ac, volume, limiter, [a.strip.tap, b.strip.tap]);
  return {
    decks: [a.deck, b.deck],
    strips: [a.strip, b.strip],
    platters: 'audioWorklet' in ac ? [a.platter(), b.platter()] : undefined,
    rack,
    sampler: createSampler(ac, rack.pads),
    grabs: createGrabSound(ac, rack.pads, songs.gain, (src, fromMs, lengthMs) => cut(ac, src, fromMs, lengthMs)),
    phones,
    loops: {
      start(part, at, rate, side, offsetS) {
        looping = side === 0 ? a.loops : b.loops;
        looping.start(part, at, rate, offsetS);
      },
      stop: (at) => looping.stop(at),
      speed: (rate, at) => looping.speed(rate, at),
      cut: (src, fromMs, lengthMs) => cut(ac, src, fromMs, lengthMs),
    },
    clock: () => ac.currentTime,
    setVolume: (to) => volume.gain.setTargetAtTime(to * HEADROOM, ac.currentTime, 0.02),
    async useSpeakers(id) {
      await (ac as AudioContext & {setSinkId?(id: string): Promise<void>}).setSinkId?.(id);
      phones.speakersChanged();
    },
    wake() {
      if (ac.state !== 'running') ac.resume().catch(() => undefined);
    },
    hear(eased, sharp) {
      smooth.getByteFrequencyData(eased);
      raw.getByteFrequencyData(sharp);
    },
  };
}
