import type {Feel} from '../app/endless';
import {LOOK_RATE, type SongShape} from './shape';
import type {Ask} from './askWorker';

/** Enough for about half a minute or more of most songs, without fetching all of each. */
const FIRST_BYTES = 2_500_000;

/** The first part of a reply; the rest is never fetched. */
export async function firstPart(res: Response, most = FIRST_BYTES): Promise<ArrayBuffer> {
  if (!res.ok || res.body === null) throw new Error('the song could not be read');
  const reader = res.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (size < most) {
    const {done, value} = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  void reader.cancel().catch(() => undefined);
  return new Blob(parts).arrayBuffer();
}

/** Listens to the first part of a song: how fast, and how loud. */
export function browserFeel(ask: Ask): (part: ArrayBuffer) => Promise<Feel> {
  return async (part) => {
    const heard = await new OfflineAudioContext(1, 1, LOOK_RATE).decodeAudioData(part);
    const sound = heard.getChannelData(0).slice(0, 60 * LOOK_RATE);
    const loud = Math.sqrt(sound.reduce((sum, v) => sum + v * v, 0) / Math.max(1, sound.length));
    const shape = (await ask((id) => ({id, sound: [sound]}), [sound.buffer])) as SongShape;
    return {everyMs: (shape.last ?? shape.first)?.everyMs ?? 0, loud};
  };
}
