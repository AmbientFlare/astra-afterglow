import type {Deck} from '../src/sound/deck';

/** A player whose clock runs while it plays, and that starts a little late like a real one. */
export class ClockDeck implements Deck {
  address = '';
  base = 0;
  since = 0;
  rate = 1;
  on = false;
  heard = 0;
  late = 0;
  onEnd = (): void => undefined;
  onFail = (): void => undefined;
  private settle(): void {
    this.base = this.positionMs();
    this.since = Date.now();
  }
  open(src: string, startMs: number): void {
    Object.assign(this, {address: src, base: startMs, on: false, rate: 1});
  }
  async play(): Promise<void> {
    this.since = Date.now() + this.late;
    this.on = true;
  }
  pause(): void {
    this.settle();
    this.on = false;
  }
  close(): void {
    this.address = '';
    this.on = false;
  }
  src = (): string => this.address;
  seek(ms: number): boolean {
    this.base = ms;
    this.since = Date.now();
    return true;
  }
  positionMs = (): number => this.base + (this.on ? Math.max(0, Date.now() - this.since) * this.rate : 0);
  durationMs = (): number => 120_000;
  bufferedMs = (): number => 120_000;
  ready = (): boolean => true;
  level(): void {}
  loud(to: number): void {
    this.heard = to;
  }
  keepPitch(): void {}
  gate(): void {}
  fade(_from: number, to: number): void {
    this.heard = to;
  }
  speed(rate: number): void {
    this.settle();
    this.rate = rate;
  }
}
