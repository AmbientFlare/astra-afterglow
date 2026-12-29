import {genreName, genreText} from './genres';
import {latin, letters, MOST_BYTES, put, read, utf16be, utf16le, utf8, view, type Tags} from './types';

const NAMES: Record<string, string> = {
  TIT2: 'TITLE', TT2: 'TITLE', TPE1: 'ARTIST', TP1: 'ARTIST', TPE2: 'ALBUMARTIST', TP2: 'ALBUMARTIST',
  TALB: 'ALBUM', TAL: 'ALBUM', TDRC: 'DATE', TYER: 'YEAR', TYE: 'YEAR', TRCK: 'TRACKNUMBER', TRK: 'TRACKNUMBER',
  TPOS: 'DISCNUMBER', TPA: 'DISCNUMBER', TCMP: 'COMPILATION', TCP: 'COMPILATION',
};

const synchsafe = (b: Uint8Array, at: number): number =>
  ((b[at] & 127) << 21) | ((b[at + 1] & 127) << 14) | ((b[at + 2] & 127) << 7) | (b[at + 3] & 127);

/** Takes out the zeros that were put after each 0xFF. */
function plain(b: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return out.slice(0, n);
}

function textOf(kind: number, b: Uint8Array): string {
  if (kind === 0) return latin(b);
  if (kind === 3) return utf8(b);
  if (kind === 2 || (b[0] === 0xfe && b[1] === 0xff)) return utf16be(b[0] === 0xfe ? b.subarray(2) : b);
  return utf16le(b[0] === 0xff && b[1] === 0xfe ? b.subarray(2) : b);
}

/** Where the text that starts at `at` ends, and where the next thing begins. */
function endOf(kind: number, b: Uint8Array, at: number): [end: number, next: number] {
  const wide = kind === 1 || kind === 2;
  for (let i = at; i < b.length; i += wide ? 2 : 1) {
    if (b[i] === 0 && (!wide || b[i + 1] === 0)) return [i, i + (wide ? 2 : 1)];
  }
  return [b.length, b.length];
}

function picture(id: string, b: Uint8Array<ArrayBuffer>): {front: boolean; blob: Blob} | null {
  const kind = b[0];
  const [, afterType] = id === 'PIC' ? [0, 4] : endOf(0, b, 1);
  const [, from] = endOf(kind, b, afterType + 1);
  return from < b.length ? {front: b[afterType] === 3, blob: new Blob([b.slice(from)])} : null;
}

/** The tag at `at`, if there is one. Returns how many bytes it takes. */
export async function readId3(file: Blob, tags: Tags, at = 0): Promise<number> {
  const head = await read(file, at, 10);
  if (head.length < 10 || letters(head, 0, 3) !== 'ID3') return 0;
  const [, , , version, , flags] = head;
  const size = synchsafe(head, 6);
  const all = 10 + size + (flags & 0x10 ? 10 : 0);
  if (size > MOST_BYTES || version < 2 || version > 4) return all;
  let b = await read(file, at + 10, size);
  if (flags & 0x80 && version < 4) b = plain(b);
  let p = 0;
  if (flags & 0x40 && version > 2) p = version === 4 ? synchsafe(b, 0) : view(b).getUint32(0) + 4;
  const short = version === 2;
  const headSize = short ? 6 : 10;
  let front = false;
  while (p + headSize <= b.length && b[p] !== 0) {
    const id = letters(b, p, short ? 3 : 4);
    const length = short
      ? (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5]
      : version === 4 ? synchsafe(b, p + 4) : view(b).getUint32(p + 4);
    const how = short || version < 4 ? 0 : b[p + 9];
    const squeezed = version === 4 ? (how & 0x0c) !== 0 : !short && (b[p + 9] & 0xc0) !== 0;
    let part = b.slice(p + headSize, p + headSize + length);
    p += headSize + length;
    if (squeezed || part.length === 0) continue;
    if (how & 1) part = part.slice(4);
    if (how & 2) part = plain(part);
    if (id === 'APIC' || id === 'PIC') {
      const found = picture(id, part);
      if (found !== null && (tags.picture === undefined || (found.front && !front))) {
        tags.picture = found.blob;
        front = found.front;
      }
    } else if (id === 'TCON' || id === 'TCO') {
      for (const one of textOf(part[0], part.subarray(1)).split('\0')) put(tags, 'GENRE', genreText(one));
    } else if (id === 'TXXX' || id === 'TXX') {
      const [end, next] = endOf(part[0], part, 1);
      put(tags, textOf(part[0], part.subarray(1, end)), textOf(part[0], part.subarray(next)));
    } else if (NAMES[id] !== undefined) {
      const values = textOf(part[0], part.subarray(1)).split('\0').filter((one) => one !== '');
      put(tags, NAMES[id], values.join(', '));
    }
  }
  return all;
}

/** The old short tag in the last 128 bytes, for what is still missing. */
export async function readOldId3(file: Blob, tags: Tags): Promise<boolean> {
  const b = await read(file, Math.max(0, file.size - 128), 128);
  if (b.length < 128 || letters(b, 0, 3) !== 'TAG') return false;
  const text = (at: number, n: number): string => latin(b.subarray(at, at + n)).split('\0')[0];
  if (tags.title === undefined) put(tags, 'TITLE', text(3, 30));
  if (tags.artist === undefined) put(tags, 'ARTIST', text(33, 30));
  if (tags.album === undefined) put(tags, 'ALBUM', text(63, 30));
  put(tags, 'YEAR', text(93, 4));
  if (b[125] === 0 && b[126] > 0) tags.track ??= b[126];
  if (tags.genres === undefined) put(tags, 'GENRE', genreName(b[127]));
  return true;
}
