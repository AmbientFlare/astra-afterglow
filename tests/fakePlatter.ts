import type {Platter} from '../src/sound/platter';

/** A platter whose clock is the clock of the test. */
export class FakePlatter implements Platter {
  src = '';
  length = 0;
  on = false;
  rate = 1;
  part: {fromMs: number; toMs: number} | null = null;
  held = false;
  private base = 0;
  private since = 0;
  onEnd = (): void => undefined;
  constructor(private lengths: Record<string, number> = {}) {}
  async load(src: string): Promise<boolean> {
    Object.assign(this, {src, length: this.lengths[src] ?? 120_000, on: false, part: null, rate: 1, base: 0});
    return true;
  }
  unload(): void {
    Object.assign(this, {src: '', length: 0, on: false, part: null, base: 0});
  }
  play(): void {
    this.settle();
    this.on = true;
  }
  pause(): void {
    this.settle();
    this.on = false;
  }
  running = (): boolean => this.on;
  private settle(): void {
    this.base = this.positionMs();
    this.since = Date.now();
  }
  seek(ms: number): void {
    this.base = ms;
    this.since = Date.now();
    if (this.part && (ms < this.part.fromMs || ms >= this.part.toMs)) this.part = null;
  }
  positionMs = (): number => {
    const at = this.base + (this.on && !this.held ? (Date.now() - this.since) * this.rate : 0);
    if (this.part && at >= this.part.toMs) return this.part.fromMs + ((at - this.part.fromMs) % (this.part.toMs - this.part.fromMs));
    return Math.min(at, this.length);
  };
  durationMs = (): number => this.length;
  speed(rate: number): void {
    this.settle();
    this.rate = rate;
  }
  keepPitch(): void {}
  shifted = 0;
  shift(by: number): void {
    this.shifted = by;
  }
  loop(part: {fromMs: number; toMs: number} | null): void {
    this.settle();
    this.part = part && {fromMs: part.fromMs, toMs: part.toMs};
  }
  grab(): void {
    this.settle();
    this.held = true;
  }
  move(ms: number): void {
    this.base += ms;
  }
  drop(): void {
    this.held = false;
    this.since = Date.now();
  }
  /** Tests call this often, as the browser would tell of the end. */
  look(): void {
    if (this.on && this.length > 0 && this.positionMs() >= this.length) {
      this.pause();
      this.onEnd();
    }
  }
}
