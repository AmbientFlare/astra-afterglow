import {openArt, type Art, type FindArt} from './art';
import {put} from './gl';

/** One of the two pictures on screen. It keeps its real shape; the shaders slide across what does not fit. */
export interface Slot {
  texture: WebGLTexture;
  art: Art | null;
  sheet: HTMLCanvasElement | null;
  aspect: number;
  lift: number;
  age: number;
  hold: number;
  effect: number;
}

const otherEffect = (than: number): number => ((Math.floor(than) + 1 + Math.floor(Math.random() * 7)) % 8) + 0.5;

const tiny = document.createElement('canvas');
tiny.width = tiny.height = 24;
let tinyPaint: CanvasRenderingContext2D | null = null;

/** Dark pictures and clips get lifted so they still light up. */
function liftOf(src: CanvasImageSource): number {
  tinyPaint ??= tiny.getContext('2d', {willReadFrequently: true})!;
  tinyPaint.drawImage(src, 0, 0, 24, 24);
  const {data} = tinyPaint.getImageData(0, 0, 24, 24);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / 255;
  return Math.max(0.45, Math.min(1, Math.log(0.4) / Math.log(Math.max(sum / 576, 0.02))));
}

/** Walks through the pictures and fades from one to the next. */
export class Slots {
  /** The picture going away, and the one coming in. */
  from: Slot;
  to: Slot;
  mix = 1;
  transition = 0;
  private list: string[] = [];
  private order: string[] = [];
  private at = -1;
  private request = 0;
  private busy = false;
  private frames = 0;

  constructor(
    private readonly gl: WebGLRenderingContext,
    textures: [WebGLTexture, WebGLTexture],
    private readonly find: FindArt,
    private readonly onBad: (address: string) => void,
  ) {
    const slot = (texture: WebGLTexture): Slot => ({
      texture, art: null, sheet: null, aspect: 1, lift: 1, age: 0, hold: 6, effect: Math.floor(Math.random() * 8) + 0.5,
    });
    this.from = slot(textures[0]);
    this.to = slot(textures[1]);
  }

  setList(list: string[], base: number, speed: number): void {
    if (list.join('\n') === this.list.join('\n')) return;
    this.list = list;
    this.order = [...list].sort(() => Math.random() - 0.5);
    this.at = -1;
    this.busy = false;
    void this.next(base, speed);
  }

  onBeat(base: number, speed: number): void {
    if (this.to.age > this.to.hold) void this.next(base, speed);
  }

  tick(dt: number, base: number, speed: number): void {
    this.frames++;
    for (const slot of [this.from, this.to]) {
      slot.age += dt;
      if (slot.art?.fresh?.()) {
        this.upload(slot);
        if (this.frames % 45 === 0 && slot.sheet) slot.lift += (liftOf(slot.sheet) - slot.lift) * 0.5;
      }
    }
    if (this.to.age > this.to.hold + 2.5) void this.next(base, speed);
    this.mix = Math.min(1, this.mix + dt / ([1.6, 0.9, 4, 0.5][base] ?? 1.6));
  }

  close(): void {
    this.request++;
    this.from.art?.stop();
    this.to.art?.stop();
  }

  private upload(slot: Slot): void {
    const {sheet, art} = slot;
    if (sheet === null || art === null) return;
    sheet.getContext('2d')!.drawImage(art.src, 0, 0, sheet.width, sheet.height);
    put(this.gl, 7, slot.texture, sheet);
  }

  /** Loads the next picture into the hidden slot, then fades to it. */
  private async next(base: number, speed: number): Promise<void> {
    if (this.busy || this.order.length === 0) return;
    if (this.order.length === 1 && this.at === 0) {
      this.to.effect = otherEffect(this.to.effect);
      this.to.hold = this.to.age + 6;
      return;
    }
    const request = ++this.request;
    this.at = (this.at + 1) % this.order.length;
    const address = this.order[this.at];
    this.busy = true;
    let art: Art;
    try {
      art = await openArt(address, this.find);
    } catch {
      if (request !== this.request) return;
      this.busy = false;
      this.order.splice(this.at--, 1);
      this.onBad(address);
      return this.next(base, speed);
    }
    if (request !== this.request) return art.stop();
    this.busy = false;
    if (this.mix >= 0.5) [this.from, this.to] = [this.to, this.from];
    const {to} = this;
    to.art?.stop();
    to.art = art;
    const sheet = document.createElement('canvas');
    const scale = Math.min(1, (art.fresh ? 960 : 1280) / Math.max(art.w, art.h));
    sheet.width = Math.max(1, Math.round(art.w * scale));
    sheet.height = Math.max(1, Math.round(art.h * scale));
    to.sheet = sheet;
    this.upload(to);
    to.aspect = art.w / art.h;
    to.lift = liftOf(sheet);
    to.age = 0;
    to.effect = otherEffect(this.from.effect);
    this.transition = Math.random() * 3;
    this.mix = 0;
    const over = Math.min(2.5, Math.max(to.aspect / 1.7778, 1.7778 / to.aspect) - 1);
    const clip = art.length > 0 ? Math.max(0.9, Math.min(1.6, art.length / 5)) : 1;
    to.hold = (base === 1 || base === 3 ? 4.5 : 7) * (1 + 0.4 * over) * clip * 2 ** (1.6 * (1 - 2 * speed));
  }
}
