import {readId3} from './id3';
import {letters, put, read, utf8, view, type Tags} from './types';

const NAMES: Record<string, string> = {
  INAM: 'TITLE', IART: 'ARTIST', IPRD: 'ALBUM', IGNR: 'GENRE', ICRD: 'DATE', ITRK: 'TRACKNUMBER',
};

export async function readWav(file: Blob, tags: Tags): Promise<void> {
  const start = await read(file, 0, 12);
  if (letters(start, 0, 4) !== 'RIFF' || letters(start, 8, 4) !== 'WAVE') return;
  tags.codec = 'wav';
  let perSecond = 0;
  for (let p = 12; p + 8 <= file.size; ) {
    const head = await read(file, p, 8);
    const name = letters(head, 0, 4);
    const size = Math.min(view(head).getUint32(4, true), file.size - p - 8);
    p += 8;
    if (name === 'fmt ') {
      const v = view(await read(file, p, 16));
      tags.channels = v.getUint16(2, true);
      perSecond = v.getUint32(8, true);
    } else if (name === 'data' && perSecond > 0) {
      tags.durationMs = (size * 1000) / perSecond;
    } else if (name === 'id3 ' || name === 'ID3 ') {
      await readId3(file, tags, p);
    } else if (name === 'LIST' && size < 1024 * 1024) {
      const b = await read(file, p, size);
      if (letters(b, 0, 4) === 'INFO') {
        for (let i = 4; i + 8 <= b.length; ) {
          const length = view(b).getUint32(i + 4, true);
          const known = NAMES[letters(b, i, 4)];
          if (known !== undefined) put(tags, known, utf8(b.subarray(i + 8, i + 8 + length)));
          i += 8 + length + (length % 2);
        }
      }
    }
    p += size + (size % 2);
  }
}
