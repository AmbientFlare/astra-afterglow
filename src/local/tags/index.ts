import {readAac, readMp3} from './mpeg';
import {readMp4} from './mp4';
import type {Tags} from './types';
import {readWav} from './wav';
import {readFlac, readOgg} from './xiph';

export type {Tags} from './types';

const READERS: Record<string, {codec: string; read(file: Blob, tags: Tags): Promise<void>}> = {
  mp3: {codec: 'mp3', read: readMp3},
  aac: {codec: 'aac', read: readAac},
  m4a: {codec: 'aac', read: readMp4},
  m4b: {codec: 'aac', read: readMp4},
  flac: {codec: 'flac', read: readFlac},
  ogg: {codec: 'vorbis', read: readOgg},
  oga: {codec: 'vorbis', read: readOgg},
  opus: {codec: 'opus', read: readOgg},
  wav: {codec: 'wav', read: readWav},
};
/** Music, but no browser plays it. */
const NOT_HERE = ['wma', 'ape', 'wv', 'aif', 'aiff', 'dsf', 'dff', 'mpc', 'tta', 'ac3', 'dts'];

export const endingOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
export const isMusic = (name: string): boolean => READERS[endingOf(name)] !== undefined;
export const isOtherMusic = (name: string): boolean => NOT_HERE.includes(endingOf(name));

/** A damaged file still gives what could be read of it. */
export async function readTags(name: string, file: Blob): Promise<Tags & {codec: string}> {
  const {codec, read} = READERS[endingOf(name)];
  const tags: Tags = {};
  await read(file, tags).catch((e: unknown) => {
    // The disk or the permission went away: that is not about this file.
    if (e instanceof DOMException) throw e;
  });
  return {...tags, codec: tags.codec ?? codec};
}
