import {readId3, readOldId3} from './id3';
import {letters, read, view, type Tags} from './types';

const RATES = [44_100, 48_000, 32_000];
const V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const AAC_RATES = [96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8000, 7350];

interface Frame {
  rate: number;
  kbps: number;
  /** Sound samples in one frame. */
  samples: number;
  channels: number;
  bytes: number;
  first: boolean;
}

function frameAt(b: Uint8Array, i: number): Frame | null {
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3;
  const layer = (b[i + 1] >> 1) & 3;
  const speed = b[i + 2] >> 4;
  const r = (b[i + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || speed === 0 || speed === 15 || r === 3) return null;
  const first = version === 3;
  const rate = RATES[r] / (first ? 1 : version === 2 ? 2 : 4);
  const kbps = (first ? V1 : V2)[speed];
  const samples = first ? 1152 : 576;
  const bytes = Math.floor((samples * kbps * 125) / rate) + ((b[i + 2] >> 1) & 1);
  return {rate, kbps, samples, channels: b[i + 3] >> 6 === 3 ? 1 : 2, bytes, first};
}

/** mp3: the length is written in the first frame, or follows from the size. */
export async function readMp3(file: Blob, tags: Tags): Promise<void> {
  const start = await readId3(file, tags);
  const old = await readOldId3(file, tags);
  tags.codec = 'mp3';
  const b = await read(file, start, 64 * 1024);
  for (let i = 0; i + 4 < b.length; i++) {
    const f = frameAt(b, i);
    // A second frame right behind it proves that this is one.
    if (f === null || (i + f.bytes + 4 < b.length && frameAt(b, i + f.bytes) === null)) continue;
    tags.channels = f.channels;
    const side = i + 4 + (f.first ? (f.channels === 1 ? 17 : 32) : f.channels === 1 ? 9 : 17);
    const name = letters(b, side, 4);
    const v = view(b);
    let frames = 0;
    if ((name === 'Xing' || name === 'Info') && v.getUint32(side + 4) & 1) frames = v.getUint32(side + 8);
    else if (letters(b, i + 36, 4) === 'VBRI') frames = v.getUint32(i + 50);
    const sound = file.size - start - i - (old ? 128 : 0);
    tags.durationMs = frames > 0 ? (frames * f.samples * 1000) / f.rate : (sound * 8) / f.kbps;
    return;
  }
}

/** Bare aac has no length written anywhere, so it follows from the first frames. */
export async function readAac(file: Blob, tags: Tags): Promise<void> {
  const start = await readId3(file, tags);
  tags.codec = 'aac';
  const b = await read(file, start, 256 * 1024);
  let i = 0;
  let frames = 0;
  let rate = 0;
  while (i + 7 < b.length && b[i] === 0xff && (b[i + 1] & 0xf6) === 0xf0) {
    const bytes = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5);
    rate = AAC_RATES[(b[i + 2] >> 2) & 15] ?? 0;
    if (bytes < 7) break;
    i += bytes;
    frames++;
  }
  if (frames > 0 && rate > 0) tags.durationMs = (((file.size - start) / (i / frames)) * 1024 * 1000) / rate;
}
