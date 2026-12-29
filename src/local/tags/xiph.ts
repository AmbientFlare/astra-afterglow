import {readId3} from './id3';
import {letters, MOST_BYTES, put, read, utf8, view, type Tags} from './types';

/** The list of names and texts that FLAC, Vorbis and Opus share. */
function comments(b: Uint8Array<ArrayBuffer>, at: number, tags: Tags): void {
  const v = view(b);
  let p = at + 4 + v.getUint32(at, true);
  const count = v.getUint32(p, true);
  p += 4;
  let front = false;
  for (let i = 0; i < count && p + 4 <= b.length; i++) {
    const length = v.getUint32(p, true);
    const line = b.subarray(p + 4, p + 4 + length);
    p += 4 + length;
    const eq = line.indexOf(61);
    if (eq < 1) continue;
    const name = letters(line, 0, Math.min(eq, 64)).toUpperCase();
    if (name === 'METADATA_BLOCK_PICTURE') {
      const raw = Uint8Array.from(atob(letters8(line.subarray(eq + 1))), (c) => c.charCodeAt(0));
      const {isFront, from, size} = pictureIn(raw);
      if (tags.picture === undefined || (isFront && !front)) tags.picture = new Blob([raw.slice(from, from + size)]);
      front ||= isFront;
    } else {
      put(tags, name, utf8(line.subarray(eq + 1)));
    }
  }
}

/** Long texts, a piece at a time: a whole picture does not fit in one call. */
function letters8(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 8192) out += letters(b, i, 8192);
  return out.trim();
}

function pictureIn(b: Uint8Array): {isFront: boolean; from: number; size: number} {
  const v = view(b);
  let p = 8 + v.getUint32(4);
  p += 4 + v.getUint32(p) + 16;
  return {isFront: v.getUint32(0) === 3, from: p + 4, size: v.getUint32(p)};
}

export async function readFlac(file: Blob, tags: Tags): Promise<void> {
  let p = await readId3(file, tags);
  if (letters(await read(file, p, 4), 0, 4) !== 'fLaC') return;
  tags.codec = 'flac';
  p += 4;
  let front = false;
  for (let last = false; !last; ) {
    const head = await read(file, p, 4);
    if (head.length < 4) return;
    last = (head[0] & 128) !== 0;
    const kind = head[0] & 127;
    const size = (head[1] << 16) | (head[2] << 8) | head[3];
    p += 4;
    if (kind === 0) {
      const b = await read(file, p, 18);
      const rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
      tags.channels = ((b[12] >> 1) & 7) + 1;
      const samples = (b[13] & 15) * 2 ** 32 + view(b).getUint32(14);
      if (rate > 0 && samples > 0) tags.durationMs = (samples * 1000) / rate;
    } else if (kind === 4) {
      comments(await read(file, p, size), 0, tags);
    } else if (kind === 6) {
      // Only its place: the picture itself is not read until it is needed.
      const at = pictureIn(await read(file, p, Math.min(size, 4096)));
      if (tags.picture === undefined || (at.isFront && !front)) tags.picture = file.slice(p + at.from, p + at.from + at.size);
      front ||= at.isFront;
    }
    p += size;
  }
}

/** The first two packets of an Ogg file, which can be spread over many pages. */
async function firstPackets(file: Blob): Promise<Uint8Array<ArrayBuffer>[]> {
  const done: Uint8Array<ArrayBuffer>[] = [];
  let parts: Uint8Array<ArrayBuffer>[] = [];
  let b = await read(file, 0, 64 * 1024);
  let p = 0;
  while (done.length < 2) {
    // A page is at most 65,307 bytes.
    if (p + 65_307 > b.length && b.length < file.size && b.length < MOST_BYTES) {
      b = await read(file, 0, b.length * 4);
    }
    if (letters(b, p, 4) !== 'OggS') break;
    const count = b[p + 26];
    let at = p + 27 + count;
    for (let i = 0; i < count; i++) {
      const lace = b[p + 27 + i];
      parts.push(b.slice(at, at + lace));
      at += lace;
      if (lace < 255) {
        done.push(new Uint8Array(await new Blob(parts).arrayBuffer()));
        parts = [];
      }
    }
    p = at;
  }
  return done;
}

export async function readOgg(file: Blob, tags: Tags): Promise<void> {
  const [head, notes] = await firstPackets(file);
  if (head === undefined) return;
  const opus = letters(head, 0, 8) === 'OpusHead';
  const vorbis = letters(head, 1, 6) === 'vorbis';
  if (!opus && !vorbis) return;
  tags.codec = opus ? 'opus' : 'vorbis';
  tags.channels = head[opus ? 9 : 11];
  if (notes !== undefined) comments(notes, opus ? 8 : 7, tags);
  const rate = opus ? 48_000 : view(head).getUint32(12, true);
  const skip = opus ? view(head).getUint16(10, true) : 0;
  // The last page knows how many samples came before its end.
  const end = await read(file, Math.max(0, file.size - 66_000), 66_000);
  for (let i = end.length - 14; i >= 0; i--) {
    if (end[i] !== 79 || letters(end, i, 4) !== 'OggS') continue;
    const samples = view(end).getUint32(i + 6, true) + view(end).getUint32(i + 10, true) * 2 ** 32;
    tags.durationMs = ((samples - skip) * 1000) / rate;
    return;
  }
}
