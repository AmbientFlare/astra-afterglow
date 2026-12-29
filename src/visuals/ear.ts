import {BINS} from '../sound/output';

const RANGES = [['bass', 1, 8], ['mid', 12, 90], ['treb', 140, 400]] as const;

function average(from: Uint8Array, start: number, end: number): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += from[i];
  return sum / (end - start);
}

/** Turns the sound of this moment into what the visuals move to. */
export class Ear {
  bass = 0;
  mid = 0;
  treb = 0;
  /** Jumps to 1 on a beat, then falls away. */
  beat = 0;
  /** Seconds since the last beat. */
  age = 9;
  phase = 0;
  hue = 0;
  cut = 0;
  sinceCut = 0;
  readonly bands = new Uint8Array(64);
  /** How fast the shapes move by themselves. */
  pace = 1;
  private beats = 0;
  private readonly loudest = {bass: 60, mid: 40, treb: 20};
  private readonly last = new Float32Array(BINS);
  private readonly jumps: number[] = [];

  /** Returns true on a beat. */
  listen(dt: number, smooth: Uint8Array, raw: Uint8Array, playing: boolean): boolean {
    for (const [name, start, end] of RANGES) {
      const now = average(smooth, start, end);
      this.loudest[name] = Math.max(now, this.loudest[name] * (1 - dt * 0.012), 15);
      const want = (now / this.loudest[name]) ** 5;
      this[name] += (want - this[name]) * Math.min(1, dt * (want > this[name] ? 22 : 7));
    }
    for (let i = 0; i < 64; i++) {
      const start = Math.floor(1 + (i / 64) ** 2.1 * 480);
      const end = Math.max(start + 1, Math.floor(1 + ((i + 1) / 64) ** 2.1 * 480));
      this.bands[i] = Math.min(255, Math.max(0, average(smooth, start, end) * (0.8 + (i / 64) * 0.9) - 45) * 1.25);
    }
    // A beat is a sudden jump in the kick and snare range compared with the last second.
    let jump = 0;
    for (let i = 1; i < 110; i++) {
      const rise = raw[i] - this.last[i];
      if (rise > 0) jump += rise * (i < 9 ? 5 : 1);
      this.last[i] = raw[i];
    }
    const {jumps} = this;
    jumps.push(jump);
    if (jumps.length > 60) jumps.shift();
    const mean = jumps.reduce((a, b) => a + b, 0) / jumps.length;
    const spread = Math.sqrt(jumps.reduce((a, b) => a + (b - mean) ** 2, 0) / jumps.length);
    this.age += dt;
    this.sinceCut += dt;
    this.beat *= Math.exp(-dt * 5.5);
    const hit = playing && jumps.length > 20 && jump > mean + 1.5 * spread && jump > 250 && this.age > 0.24;
    if (hit) {
      this.beat = 1;
      this.age = 0;
      this.hue += 0.045;
      if (++this.beats % 4 === 0 && this.sinceCut > 1.4) {
        this.cut++;
        this.sinceCut = 0;
      }
    }
    this.phase += dt * this.pace * (0.18 + 1.5 * this.bass + 1.6 * this.beat);
    this.hue += dt * this.pace * 0.012;
    return hit;
  }
}
