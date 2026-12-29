/** The knobs of one deck. Tones in dB, the filter from -1 (only low notes) over 0 (open) to 1 (only high notes). */
export interface StripKnobs {
  gain: number;
  low: number;
  mid: number;
  high: number;
  filter: number;
  /** How much the filter rings, 0..1. */
  ring: number;
  /** The volume slider of the deck, 0..1. */
  volume: number;
}
/** How loud a volume slider is where it stands. */
export const slideLoud = (at: number): number => at * at;
export const PLAIN_STRIP: StripKnobs = {gain: 0, low: 0, mid: 0, high: 0, filter: 0, ring: 0, volume: 1};
/** A tone this far down is gone. */
export const KILL_DB = -40;
export const MOST_TONE_DB = 6;

export interface Strip {
  input: AudioNode;
  output: AudioNode;
  /** The deck before its volume slider, for headphones. */
  tap: AudioNode;
  set(knobs: StripKnobs): void;
}

const EASE_S = 0.015;

/** Tone knobs and a filter for one deck. */
export function createStrip(ac: BaseAudioContext): Strip {
  const tone = (type: BiquadFilterType, hz: number): BiquadFilterNode => {
    const node = ac.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = 0.7;
    return node;
  };
  const open = ac.sampleRate / 2;
  const gain = ac.createGain();
  const low = tone('lowshelf', 250);
  const mid = tone('peaking', 1000);
  const high = tone('highshelf', 4000);
  const lowOnly = tone('lowpass', open);
  const highOnly = tone('highpass', 10);
  const volume = ac.createGain();
  gain.connect(low).connect(mid).connect(high).connect(lowOnly).connect(highOnly).connect(volume);
  const glide = (param: AudioParam, to: number): void => {
    param.setTargetAtTime(to, ac.currentTime, EASE_S);
  };
  return {
    input: gain,
    output: volume,
    tap: highOnly,
    set(k) {
      glide(gain.gain, 10 ** (k.gain / 20));
      glide(volume.gain, slideLoud(k.volume));
      glide(low.gain, k.low);
      glide(mid.gain, k.mid);
      glide(high.gain, k.high);
      // Ears hear pitch in steps that double, so the knob moves that way too.
      glide(lowOnly.frequency, k.filter < -0.02 ? 80 * (open / 80) ** (1 + k.filter) : open);
      glide(highOnly.frequency, k.filter > 0.02 ? 20 * 400 ** k.filter : 10);
      // In dB for these two kinds of filter. Kept low, so it never howls.
      const q = 0.7 + k.ring * 9;
      glide(lowOnly.Q, k.filter < -0.02 ? q : 0.7);
      glide(highOnly.Q, k.filter > 0.02 ? q : 0.7);
    },
  };
}
