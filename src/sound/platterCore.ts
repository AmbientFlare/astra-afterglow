/**
 * The record player of a deck in somebody's hands: it reads the samples of a whole song itself, so
 * loops close exactly, a cue sounds at once, and the song can be moved by hand, backwards too.
 * Knows nothing of browsers, so it can be tested. Places are in samples of the song.
 */
export interface Loop {
  from: number;
  to: number;
}

/** A jump would click, so the old place fades out under the new one this long. */
const BLEND_S = 0.005;
/** Starting and stopping are eased this long. */
const EASE_S = 0.004;
/** How fast the record follows the hand. */
const HAND_S = 0.012;
/** A let-go record is back at its speed after this. */
const SPIN_S = 0.06;
/** The pieces that keep the pitch: each one this long, half over the one before. */
const PIECE_S = 0.06;
const SEEK_S = 0.012;

export class PlatterCore {
  private parts: Int16Array[] = [];
  private songRate = 44_100;
  length = 0;
  pos = 0;
  rate = 1;
  playing = false;
  loop: Loop | null = null;
  keep = false;
  /** How much higher the notes are than the speed makes them. 1 leaves them alone. */
  tone = 1;
  /** Set when the song ran out. Whoever looks takes it away. */
  ended = false;
  private loudness = 0;
  /** The speed of the record right now, in song samples per output sample over the plain step. */
  private spin = 1;
  private hand: number | null = null;
  private ghost = {pos: 0, left: 0, step: 0};
  private blend: number;
  private piece: {at: number; next: number; i: number; half: number} | null = null;

  constructor(private outRate: number) {
    this.blend = Math.round(BLEND_S * outRate);
  }

  load(parts: Int16Array[], songRate: number): void {
    this.parts = parts;
    this.songRate = songRate;
    this.length = parts[0]?.length ?? 0;
    this.pos = 0;
    this.playing = false;
    this.loudness = 0;
    this.loop = null;
    this.tone = 1;
    this.hand = null;
    this.ended = false;
    this.piece = null;
    this.ghost.left = 0;
  }

  private step(): number {
    return this.songRate / this.outRate;
  }

  seek(to: number): void {
    this.leaveGhost();
    this.pos = Math.max(0, Math.min(this.length, to));
    this.piece = null;
    this.ended = false;
    if (this.hand !== null) this.hand = this.pos;
    const {loop} = this;
    if (loop !== null && (this.pos < loop.from || this.pos >= loop.to)) this.loop = null;
  }

  play(): void {
    if (this.length === 0 || this.pos >= this.length) return;
    this.playing = true;
    if (this.hand === null) this.spin = this.rate;
  }

  pause(): void {
    this.playing = false;
  }

  /** From now on the record goes where the hand goes. */
  grab(): void {
    this.hand = this.pos;
    this.piece = null;
  }
  move(by: number): void {
    if (this.hand !== null) this.hand = Math.max(0, Math.min(this.length, this.hand + by));
  }
  drop(): void {
    this.hand = null;
  }
  get held(): boolean {
    return this.hand !== null;
  }

  private leaveGhost(): void {
    if (this.loudness === 0) return;
    this.ghost = {pos: this.pos, left: this.blend, step: this.step() * this.spin};
  }

  /** The sound at a place, between the samples too. Inside a loop its end is followed by its start. */
  private at(part: Int16Array, place: number): number {
    const i = Math.floor(place);
    const t = place - i;
    const n = this.length;
    const get = (j: number): number => (j < 0 || j >= n ? 0 : part[j]);
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    if (t === 0) return b / 32768;
    return (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))) / 32768;
  }

  /** Where a place further on really is, with the loop. */
  private wrap(place: number): number {
    const {loop} = this;
    if (loop === null || place < loop.to || loop.to <= loop.from) return place;
    return loop.from + ((place - loop.from) % (loop.to - loop.from));
  }

  /** The place near `wanted` that goes on most like `from` does. */
  private alike(from: number, wanted: number): number {
    const reach = Math.round(SEEK_S * this.songRate);
    const part = this.parts[0];
    const many = Math.round(0.012 * this.songRate);
    let [best, most] = [0, -Infinity];
    const score = (off: number, every: number): number => {
      let [sum, power] = [0, 1];
      for (let i = 0; i < many; i += every) {
        const a = part[Math.floor(this.wrap(from + i))] ?? 0;
        const b = part[Math.floor(this.wrap(wanted + off + i))] ?? 0;
        sum += a * b;
        power += b * b;
      }
      return sum / Math.sqrt(power);
    };
    for (let off = -reach; off <= reach; off += 6) {
      const s = score(off, 6);
      if (s > most) [best, most] = [off, s];
    }
    const near = best;
    most = -Infinity;
    for (let off = near - 5; off <= near + 5; off++) {
      const s = score(off, 3);
      if (s > most) [best, most] = [off, s];
    }
    return Math.max(0, wanted + best);
  }

  render(left: Float32Array, right: Float32Array): void {
    const base = this.step();
    const [l, r] = [this.parts[0], this.parts[1] ?? this.parts[0]];
    const ease = 1 / (EASE_S * this.outRate);
    const follow = 1 / (HAND_S * this.outRate);
    const spinUp = 1 / (SPIN_S * this.outRate);
    for (let i = 0; i < left.length; i++) {
      if (l === undefined) {
        left[i] = right[i] = 0;
        continue;
      }
      const moving = this.playing || this.hand !== null;
      const want = moving ? 1 : 0;
      this.loudness += Math.max(-ease, Math.min(ease, want - this.loudness));
      if (this.loudness <= 0) {
        this.loudness = 0;
        this.ghost.left = 0;
        left[i] = right[i] = 0;
        continue;
      }
      let [a, b] = [0, 0];
      const stretch = this.hand === null && this.playing && (this.tone !== 1 || (this.keep && (this.piece !== null || this.rate !== 1)));
      if (stretch) {
        const half = Math.round((PIECE_S / 2) * this.outRate);
        this.piece ??= {at: this.pos, next: this.pos, i: 0, half};
        const p = this.piece;
        const read = base * this.tone * (this.keep ? 1 : this.rate);
        if (p.i >= p.half) {
          // The second half of the old piece fades out while the first half of the new one fades in.
          const goesOn = this.wrap(p.next + p.half * read);
          p.at = goesOn;
          p.next = this.wrap(this.alike(goesOn, this.pos));
          p.i = 0;
        }
        const fade = 0.5 - 0.5 * Math.cos((Math.PI * p.i) / p.half);
        const [old, now] = [this.wrap(p.at + p.i * read), this.wrap(p.next + p.i * read)];
        a = this.at(l, old) * (1 - fade) + this.at(l, now) * fade;
        b = this.at(r, old) * (1 - fade) + this.at(r, now) * fade;
        p.i++;
        this.spin = this.rate;
      } else {
        this.piece = null;
        if (this.hand !== null) this.spin = ((this.hand - this.pos) * follow) / base;
        else if (this.playing && this.spin !== this.rate) {
          const gap = this.rate - this.spin;
          this.spin = Math.abs(gap) < 0.0005 ? this.rate : this.spin + gap * Math.min(1, spinUp * 4);
        }
        a = this.at(l, this.pos);
        b = this.at(r, this.pos);
        // A record that stands still makes no sound.
        if (this.hand !== null) {
          const slow = Math.min(1, Math.abs(this.spin) * 8);
          a *= slow;
          b *= slow;
        }
      }
      const {ghost} = this;
      if (ghost.left > 0) {
        const old = ghost.left / this.blend;
        a = a * (1 - old) + this.at(l, ghost.pos) * old;
        b = b * (1 - old) + this.at(r, ghost.pos) * old;
        ghost.pos += ghost.step;
        ghost.left--;
      }
      left[i] = a * this.loudness;
      right[i] = b * this.loudness;
      if (!moving) continue;
      this.pos += base * this.spin;
      if (this.pos < 0) this.pos = 0;
      if (this.loop !== null && this.hand === null && this.pos >= this.loop.to) {
        if (this.piece === null) this.leaveGhost();
        this.pos = this.wrap(this.pos);
      }
      if (this.pos >= this.length) {
        this.pos = this.length;
        if (this.hand === null) {
          this.playing = false;
          this.ended = true;
          this.loudness = 0;
        }
      }
    }
  }
}
