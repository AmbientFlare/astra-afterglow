/** Sounds the pads start with. All of them are worked out here, so none belongs to anybody. */
export const MADE = {
  boom: 'Boom', kick: 'Kick', clap: 'Clap', hat: 'Hi-hat', horn: 'Horn', laser: 'Laser', siren: 'Siren', riser: 'Riser',
} as const;
export type Made = keyof typeof MADE;

const SECONDS: Record<Made, number> = {boom: 2.2, kick: 0.45, clap: 0.35, hat: 0.12, horn: 1.1, laser: 0.5, siren: 2, riser: 4};
const TURN = Math.PI * 2;

export function madeSound(name: Made, rate: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(SECONDS[name] * rate));
  const length = SECONDS[name];
  // The same noise each time, so a pad always sounds the same.
  let seed = 1;
  const noise = (): number => {
    seed = (seed * 16_807) % 2_147_483_647;
    return (seed / 2_147_483_647) * 2 - 1;
  };
  let phase = 0;
  let last = 0;
  const wave = (hz: number): number => {
    phase += hz / rate;
    return Math.sin(phase * TURN);
  };
  const at: Record<Made, (t: number) => number> = {
    boom: (t) => wave(38 + 70 * Math.exp(-t * 7)) * Math.exp(-t * 1.9),
    kick: (t) => wave(48 + 130 * Math.exp(-t * 32)) * Math.exp(-t * 9),
    clap(t) {
      const n = noise();
      const high = n - last;
      last = n;
      const burst = t < 0.03 ? Math.exp(-(t % 0.01) * 260) : Math.exp(-(t - 0.03) * 20);
      return high * 0.6 * burst;
    },
    hat(t) {
      const n = noise();
      const high = n - last;
      last = n;
      return high * 0.45 * Math.exp(-t * 45);
    },
    horn: (t) => [233, 294, 349].reduce((sum, hz) => sum + (((hz * t) % 1) * 2 - 1) * 0.24, 0) * Math.min(1, (length - t) * 5),
    laser: (t) => wave(180 + 2400 * Math.exp(-t * 11)) * 0.6 * Math.exp(-t * 5),
    siren: (t) => wave(760 + 330 * Math.sin(t * TURN)) * 0.45,
    riser(t) {
      const part = t / length;
      last += (noise() - last) * (0.03 + 0.7 * part * part);
      return (last * 0.7 + wave(140 * 8 ** part) * 0.25) * part;
    },
  };
  const soft = rate * 0.004;
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / soft, (out.length - 1 - i) / soft);
    out[i] = Math.max(-0.85, Math.min(0.85, at[name](i / rate))) * edge;
  }
  return out;
}
