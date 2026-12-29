import {PlatterCore} from './platterCore';

/** The same sound faster or slower, with its pitch left alone. */
export function bend(channels: Float32Array[], rate: number, by: number): Float32Array<ArrayBuffer>[] {
  const core = new PlatterCore(rate);
  core.load(channels.map((one) => Int16Array.from(one, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767))), rate);
  core.keep = true;
  core.rate = by;
  core.play();
  const length = Math.round(channels[0].length / by);
  const out = [new Float32Array(length), new Float32Array(length)];
  core.render(out[0], out[1]);
  return out.slice(0, channels.length);
}
