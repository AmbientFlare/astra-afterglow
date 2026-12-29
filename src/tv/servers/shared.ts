import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import {ServerError} from '../core/types';
import type {ServerKind, Song} from '../core/types';
import {version} from '../../../package.json';
import {md5} from './md5';
import type {Raw} from './http';

export const CLIENT = 'Astra Afterglow';
export const CLIENT_VERSION = version;
/** Safe on every server: LMS refuses pages over 1000, others clamp at 500. */
export const MAX_PAGE = 500;

export const playlistChanged = () =>
  new ServerError('server', 'This playlist was changed somewhere else. Take a look, then try again.');

// ---- Servers differ in how they write lists, numbers and booleans. ----
export const list = (value: unknown): Raw[] =>
  value === undefined || value === null || value === ''
    ? []
    : Array.isArray(value)
    ? value
    : [value as Raw];
export const str = (value: unknown): string | undefined =>
  value === undefined || value === null || value === ''
    ? undefined
    : String(value);
export const num = (value: unknown): number | undefined => {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(n) ? n : undefined;
};
export const bool = (value: unknown): boolean =>
  value === true || value === 'true';

/** Biographies arrive as HTML with a "Read more on Last.fm" link at the end. */
export const plainText = (html: unknown): string | undefined =>
  str(
    String(html ?? '')
      .replace(/<a\b[^>]*>\s*read more[\s\S]*?<\/a>\.?/gi, '')
      .replace(/<br\s*\/?>|<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;|&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  );

const CONTAINERS: Record<string, string> = {
  asf: 'wma',
  oga: 'ogg',
  mp4: 'm4a',
  m4b: 'm4a',
  aif: 'aiff',
  wave: 'wav',
  wv: 'wavpack',
};
const CODEC_OF_CONTAINER: Record<string, string> = {
  ogg: 'vorbis',
  m4a: 'aac',
  dsf: 'dsd',
  dff: 'dsd',
};

/** One spelling for formats, whichever server they came from. */
export const audioFormat = (
  rawContainer: unknown,
  rawCodec?: unknown,
): {codec: string; container: string} => {
  const names = String(rawContainer ?? '')
    .toLowerCase()
    .split(',')
    .map((name) => name.trim());
  const first = names.includes('m4a') ? 'm4a' : names[0];
  const container = CONTAINERS[first] ?? first;
  let codec = String(rawCodec ?? '').toLowerCase();
  if (/^pcm_/.test(codec)) {
    codec = container === 'aiff' ? 'aiff' : 'wav';
  } else if (/^wma/.test(codec)) {
    codec = 'wma';
  } else if (/^dsd/.test(codec)) {
    codec = 'dsd';
  }
  return {
    codec: codec || CODEC_OF_CONTAINER[container] || container,
    container,
  };
};

export const randomText = (length: number): string => {
  let out = '';
  while (out.length < length) {
    out += Math.random().toString(36).slice(2);
  }
  return out.slice(0, length);
};

/** Same account on the same server gives the same id, so adding it twice replaces it. */
export const profileId = (kind: ServerKind, server: string, user: string) =>
  md5(`${kind}|${server}|${user.toLowerCase()}`);

const DEVICE_KEY = 'astra-music.device.v1';
let deviceId: Promise<string> | undefined;
/** Kept between runs, or every sign-in would add another device to the server's list. */
export const getDeviceId = (): Promise<string> => {
  deviceId =
    deviceId ??
    (async () => {
      const fresh = `astra-music-${randomText(24)}`;
      try {
        const saved = await AsyncStorage.getItem(DEVICE_KEY);
        if (saved) {
          return saved;
        }
        await AsyncStorage.setItem(DEVICE_KEY, fresh);
      } catch {
        // Storage trouble must not stop someone signing in.
      }
      return fresh;
    })();
  return deviceId;
};

/**
 * Fills a list of similar songs from the best source to the weakest, without
 * the song itself or repeats. A source that fails is skipped.
 */
export const collectSimilar = async (
  seed: Song,
  limit: number,
  sources: Array<(count: number) => Promise<Song[]>>,
): Promise<Song[]> => {
  const seen = new Set([seed.id]);
  const found: Song[] = [];
  let failure: unknown;
  let worked = false;
  for (const source of sources) {
    if (found.length >= limit) {
      break;
    }
    try {
      // Extra, because some of these will be the seed or repeats.
      const songs = await source(Math.min(limit + 10, MAX_PAGE));
      worked = true;
      songs.forEach((song) => {
        if (!seen.has(song.id)) {
          seen.add(song.id);
          found.push(song);
        }
      });
    } catch (error) {
      failure = failure ?? error;
      if (
        error instanceof ServerError &&
        (error.reason === 'unreachable' || error.reason === 'auth')
      ) {
        break;
      }
    }
  }
  if (!found.length && !worked && failure) {
    throw failure;
  }
  return found.slice(0, limit);
};

export const chunks = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
};

export const shuffled = <T>(items: T[]): T[] => {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
