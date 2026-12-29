import {PlatterCore} from './platterCore';
import type {ToPlatter} from './platter';

declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, one: unknown): void;
declare class AudioWorkletProcessor {
  port: MessagePort;
}

/** Tells where the song is this often, in blocks of 128 samples. */
const TELL_EVERY = 4;

/** Runs one platter on the sound thread. */
class PlatterProcessor extends AudioWorkletProcessor {
  private core = new PlatterCore(sampleRate);
  private seen = 0;
  private blocks = 0;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<ToPlatter>) => this.take(e.data);
  }

  private take(m: ToPlatter): void {
    const {core} = this;
    this.seen = m.id;
    if (m.load) core.load(m.load.parts, m.load.rate);
    if (m.rate !== undefined) core.rate = m.rate;
    if (m.keep !== undefined) core.keep = m.keep;
    if (m.tone !== undefined) core.tone = m.tone;
    if (m.seek !== undefined) core.seek(m.seek);
    if (m.loop !== undefined) core.loop = m.loop;
    if (m.hand === 'grab') core.grab();
    if (m.move !== undefined) core.move(m.move);
    if (m.hand === 'drop') core.drop();
    if (m.play === true) core.play();
    if (m.play === false) core.pause();
  }

  process(_in: Float32Array[][], [out]: Float32Array[][]): boolean {
    this.core.render(out[0], out[1] ?? new Float32Array(out[0].length));
    const {ended} = this.core;
    if (ended || ++this.blocks % TELL_EVERY === 0) {
      this.core.ended = false;
      this.port.postMessage({id: this.seen, pos: this.core.pos, at: currentTime + 128 / sampleRate, ended});
    }
    return true;
  }
}
registerProcessor('platter', PlatterProcessor);
