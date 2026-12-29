/** One picture of a moving WebP or GIF, as a file of its own. */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
  ms: number;
  /** Drawn over what was there, not in place of it. */
  over: boolean;
  /** The file already has the size of the whole picture. */
  full: boolean;
  /** Taken away again before the next one. */
  wipe: boolean;
  blob: Blob;
}
export interface Animation {
  w: number;
  h: number;
  frames: Frame[];
}
type Bytes = Uint8Array<ArrayBuffer>;

// Browsers only hand over the first frame of an animated WebP or GIF, so the file is split here.
export function webpFrames(b: Bytes): Animation | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const id = (o: number): string => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const u24 = (o: number): number => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  if (id(0) !== 'RIFF' || id(8) !== 'WEBP' || id(12) !== 'VP8X' || !(b[20] & 2)) return null;
  const out: Animation = {w: u24(24) + 1, h: u24(27) + 1, frames: []};
  for (let o = 12; o + 8 <= b.length; ) {
    const size = view.getUint32(o + 4, true);
    const p = o + 8;
    if (id(o) === 'ANMF' && p + size <= b.length) {
      const w = u24(p + 6) + 1;
      const h = u24(p + 9) + 1;
      const body = b.subarray(p + 16, p + size);
      const alpha = id(p + 16) === 'ALPH';
      const extra = alpha ? 18 : 0;
      const head = new Uint8Array(12 + extra);
      const v = new DataView(head.buffer);
      head.set([82, 73, 70, 70]);
      v.setUint32(4, 4 + extra + body.length, true);
      head.set([87, 69, 66, 80], 8);
      if (alpha) {
        head.set([86, 80, 56, 88, 10, 0, 0, 0, 16], 12);
        v.setUint16(24, (w - 1) & 0xffff, true);
        head[26] = (w - 1) >> 16;
        v.setUint16(27, (h - 1) & 0xffff, true);
        head[29] = (h - 1) >> 16;
      }
      out.frames.push({
        x: u24(p) * 2, y: u24(p + 3) * 2, w, h, ms: u24(p + 12),
        over: !(b[p + 15] & 2), full: false, wipe: (b[p + 15] & 1) === 1,
        blob: new Blob([head, body], {type: 'image/webp'}),
      });
    }
    o = p + size + (size & 1);
  }
  return out.frames.length > 1 ? out : null;
}

export function gifFrames(b: Bytes): Animation | null {
  if (b[0] !== 71 || b[1] !== 73 || b[2] !== 70) return null;
  const u16 = (o: number): number => b[o] | (b[o + 1] << 8);
  const table = (flags: number): number => (flags & 128 ? 3 << ((flags & 7) + 1) : 0);
  const out: Animation = {w: u16(6), h: u16(8), frames: []};
  let o = 13 + table(b[10]);
  let control: Bytes | null = null;
  const head = b.subarray(0, o);
  const skip = (): void => {
    while (o < b.length && b[o] !== 0) o += b[o] + 1;
    o++;
  };
  while (o < b.length && b[o] !== 59) {
    const start = o;
    if (b[o] === 33) {
      o += 2;
      skip();
      if (b[start + 1] === 249) control = b.subarray(start, o);
    } else if (b[o] === 44) {
      o += 11 + table(b[o + 9]);
      skip();
      out.frames.push({
        x: u16(start + 1), y: u16(start + 3), w: u16(start + 5), h: u16(start + 7),
        ms: (control === null ? 10 : control[4] | (control[5] << 8)) * 10,
        over: true, full: true, wipe: control !== null && ((control[3] >> 2) & 7) === 2,
        blob: new Blob([head, control ?? new Uint8Array(), b.subarray(start, o), new Uint8Array([59])], {type: 'image/gif'}),
      });
      control = null;
    } else break;
  }
  return out.frames.length > 1 ? out : null;
}
