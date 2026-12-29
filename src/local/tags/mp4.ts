import {genreName} from './genres';
import {letters, MOST_BYTES, put, read, utf8, view, type Tags} from './types';

const NAMES: Record<string, string> = {
  '\u00a9nam': 'TITLE', '\u00a9ART': 'ARTIST', aART: 'ALBUMARTIST', '\u00a9alb': 'ALBUM',
  '\u00a9gen': 'GENRE', '\u00a9day': 'DATE',
};

interface Box {
  name: string;
  from: number;
  to: number;
}

/** The boxes inside a part of the file. */
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const found: Box[] = [];
  const v = view(b);
  for (let p = from; p + 8 <= to; ) {
    const size = v.getUint32(p) || to - p;
    if (size < 8) break;
    found.push({name: letters(b, p + 4, 4), from: p + 8, to: Math.min(to, p + size)});
    p += size;
  }
  return found;
}

function inside(b: Uint8Array, box: Box | undefined, ...path: string[]): Box | undefined {
  let at = box;
  for (const name of path) {
    if (at === undefined) return undefined;
    // "meta" has four more bytes in front.
    const from = at.name === 'meta' ? at.from + 4 : at.from;
    at = boxes(b, from, at.to).find((one) => one.name === name);
  }
  return at;
}

function songData(b: Uint8Array<ArrayBuffer>, list: Box, tags: Tags): void {
  const v = view(b);
  for (const item of boxes(b, list.from, list.to)) {
    const data = inside(b, item, 'data');
    if (data === undefined) continue;
    const from = data.from + 8;
    const text = (): string => utf8(b.subarray(from, data.to));
    if (NAMES[item.name] !== undefined) put(tags, NAMES[item.name], text());
    else if (item.name === 'trkn') tags.track = v.getUint16(from + 2) || undefined;
    else if (item.name === 'disk') tags.disc = v.getUint16(from + 2) || undefined;
    else if (item.name === 'cpil') tags.mixed = b[from] === 1;
    else if (item.name === 'gnre' && tags.genres === undefined) put(tags, 'GENRE', genreName(v.getUint16(from) - 1));
    else if (item.name === 'covr') tags.picture ??= new Blob([b.slice(from, data.to)]);
    else if (item.name === '----') {
      const name = inside(b, item, 'name');
      if (name !== undefined) put(tags, utf8(b.subarray(name.from + 4, name.to)), text());
    }
  }
}

/** m4a: everything is in the "moov" box, at the start or at the end. */
export async function readMp4(file: Blob, tags: Tags): Promise<void> {
  for (let p = 0; p + 8 <= file.size; ) {
    const head = await read(file, p, 16);
    const v = view(head);
    let size = v.getUint32(0);
    if (size === 1 && head.length === 16) size = v.getUint32(8) * 2 ** 32 + v.getUint32(12);
    if (size === 0) size = file.size - p;
    if (size < 8) return;
    if (letters(head, 4, 4) !== 'moov') {
      p += size;
      continue;
    }
    if (size > MOST_BYTES) return;
    const b = await read(file, p, size);
    const moov: Box = {name: 'moov', from: 8, to: b.length};
    const time = inside(b, moov, 'mvhd');
    if (time !== undefined) {
      const long = b[time.from] === 1;
      const m = view(b);
      const at = time.from + (long ? 20 : 12);
      const scale = m.getUint32(at);
      const length = long ? m.getUint32(at + 4) * 2 ** 32 + m.getUint32(at + 8) : m.getUint32(at + 4);
      if (scale > 0) tags.durationMs = (length * 1000) / scale;
    }
    for (const track of boxes(b, moov.from, moov.to).filter((one) => one.name === 'trak')) {
      const kinds = inside(b, track, 'mdia', 'minf', 'stbl', 'stsd');
      if (kinds === undefined) continue;
      const kind = letters(b, kinds.from + 12, 4);
      if (kind !== 'mp4a' && kind !== 'alac') continue;
      tags.codec = kind === 'alac' ? 'alac' : 'aac';
      tags.channels = view(b).getUint16(kinds.from + 32);
    }
    const list = inside(b, moov, 'udta', 'meta', 'ilst');
    if (list !== undefined) songData(b, list, tags);
    return;
  }
}
