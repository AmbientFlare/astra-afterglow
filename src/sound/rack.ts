/** What the DJ can switch on over the music. */
export const EFFECTS = ['bass', 'echo', 'sweep', 'build', 'space', 'flanger', 'phaser'] as const;
export type Effect = (typeof EFFECTS)[number];

/** The middle of each equalizer band, in Hz. */
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16_000] as const;
/** The most a band goes up or down, in dB. */
export const MOST_DB = 12;

export interface Rack {
  /** The music goes in here, */
  input: AudioNode;
  /** and sounds that no effect should touch here. */
  pads: AudioNode;
  /** `at` is on the audio clock, in seconds. `beatMs` sets the pace of the effect. */
  turn(effect: Effect, on: boolean, at: number, beatMs: number): void;
  /** Everything back to plain music, without a click. */
  reset(at: number): void;
  /** How strong the effects are, 0..1, and the time between echoes. Also changes what is on already. */
  tune(amounts: Partial<Record<string, number>>, echoBeats: number): void;
  equalize(on: boolean, bandsDb: readonly number[], preampDb: number): void;
}

/** Below everything anybody hears. */
const OPEN_LOW_HZ = 10;
const LONGEST_ECHO_S = 1.5;
/** Weakest, usual and strongest. Repeats always get softer, so an echo that is left on cannot grow. */
const RANGE = {
  bass: [-10, -30, -45],
  sweep: [1600, 450, 180],
  build: [250, 700, 1600],
  echo: [0.18, 0.4, 0.6],
  back: [0.25, 0.45, 0.65],
  space: [0.12, 0.35, 0.6],
  flanger: [0.25, 0.5, 0.7],
  phaser: [0.3, 0.6, 0.8],
} as const;
const HALL_S = 2.4;
const QUICK_S = 0.02;
/** Bringing the low notes back faster than this makes a thump. */
const LET_GO_S = 0.8;

/** Equalizer and effects. They only take sound away or add a soft echo; the limiter comes after them. */
export function createRack(ac: BaseAudioContext, out: AudioNode): Rack {
  const filter = (type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => {
    const node = ac.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    return node;
  };
  const gain = (value: number): GainNode => {
    const node = ac.createGain();
    node.gain.value = value;
    return node;
  };
  // At half the sample rate this filter lets everything through.
  const openHigh = ac.sampleRate / 2;
  const preamp = gain(1);
  const bands = BANDS.map((hz) => filter('peaking', Math.min(hz, openHigh * 0.9), 1.4));
  const bass = filter('lowshelf', 200);
  const low = filter('lowpass', openHigh);
  const high = filter('highpass', OPEN_LOW_HZ);
  const send = gain(0);
  const echo = ac.createDelay(LONGEST_ECHO_S);
  const back = gain(RANGE.back[1]);
  const pads = gain(1);
  [...bands, bass, low, high].reduce<AudioNode>((from, to) => from.connect(to), preamp).connect(out);
  high.connect(send).connect(echo).connect(out);
  echo.connect(back).connect(echo);
  pads.connect(out);
  // A big room, made of noise that fades.
  const hall = ac.createConvolver();
  const room = ac.createBuffer(2, Math.round(HALL_S * ac.sampleRate), ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = room.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  hall.buffer = room;
  const wave = (hz: number, depth: number, params: AudioParam[]): void => {
    const slow = ac.createOscillator();
    const far = gain(depth);
    slow.frequency.value = hz;
    slow.connect(far);
    for (const param of params) far.connect(param);
    slow.start();
  };
  const short = ac.createDelay(0.02);
  short.delayTime.value = 0.004;
  wave(0.2, 0.003, [short.delayTime]);
  const turns = [400, 700, 1200, 2000].map((hz) => filter('allpass', hz, 0.6));
  wave(0.3, 900, turns.map((one) => one.detune));
  /** How much of each of these is added to the music. */
  const extra = {space: gain(0), flanger: gain(0), phaser: gain(0)};
  high.connect(extra.space).connect(hall).connect(out);
  high.connect(extra.flanger).connect(short).connect(out);
  turns.reduce<AudioNode>((from, to) => from.connect(to), high.connect(extra.phaser)).connect(out);

  /** Glides from wherever it is, also when another glide was still going. */
  const glide = (param: AudioParam, to: number, at: number, overS: number): void => {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(to, at, overS / 4);
  };
  let amounts: Partial<Record<string, number>> = {};
  let echoBeats = 0.75;
  const active = new Map<Effect, number>();
  const strength = (effect: Effect, [weak, usual, strong]: readonly [number, number, number]): number => {
    const saved = amounts[effect];
    const to = typeof saved === 'number' && Number.isFinite(saved) ? Math.min(1, Math.max(0, saved)) : 0.5;
    return to < 0.5 ? weak + (usual - weak) * to * 2 : usual + (strong - usual) * (to * 2 - 1);
  };
  const turn: Rack['turn'] = (effect, on, at, beatMs) => {
    const beat = beatMs / 1000;
    if (on) active.set(effect, beatMs);
    else active.delete(effect);
    if (effect === 'bass') glide(bass.gain, on ? strength('bass', RANGE.bass) : 0, at, QUICK_S * 2);
    if (effect === 'sweep') glide(low.frequency, on ? strength('sweep', RANGE.sweep) : openHigh, at, on ? beat * 8 : beat);
    if (effect === 'build') glide(high.frequency, on ? strength('build', RANGE.build) : OPEN_LOW_HZ, at, on ? beat * 16 : LET_GO_S);
    if (effect === 'echo') {
      if (on) echo.delayTime.setValueAtTime(Math.min(LONGEST_ECHO_S, beat * echoBeats), at);
      glide(back.gain, strength('echo', RANGE.back), at, QUICK_S);
      glide(send.gain, on ? strength('echo', RANGE.echo) : 0, at, QUICK_S * 4);
    }
    if (effect === 'space' || effect === 'flanger' || effect === 'phaser') {
      glide(extra[effect].gain, on ? strength(effect, RANGE[effect]) : 0, at, QUICK_S * 4);
    }
  };
  return {
    input: preamp,
    pads,
    turn,
    reset: (at) => EFFECTS.forEach((effect) => turn(effect, false, at, 100)),
    tune(to, beats) {
      amounts = to;
      echoBeats = Math.min(2, Math.max(0.25, beats));
      for (const [effect, beatMs] of active) turn(effect, true, ac.currentTime, beatMs);
    },
    equalize(on, bandsDb, preampDb) {
      const now = ac.currentTime;
      const safe = (db: number | undefined): number => (on ? Math.min(MOST_DB, Math.max(-MOST_DB, db ?? 0)) : 0);
      bands.forEach((band, i) => glide(band.gain, safe(bandsDb[i]), now, QUICK_S * 4));
      glide(preamp.gain, 10 ** (safe(preampDb) / 20), now, QUICK_S * 4);
    },
  };
}
