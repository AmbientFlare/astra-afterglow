import type {SongShape} from '../sound/shape';
import type {SavedShapes} from '../sound/shapes';
import type {Blobs} from './blobs';

/** Goes up when songs are looked at in a new way, so that old answers no longer count. */
const VERSION = 2;
/** Parts of an address that say who asks, not which song it is. */
const ABOUT_ME = /^(u|t|s|p|apikey|api_key|token|deviceid|playsessionid)$/i;

/** The address of a song holds a login, so only a fingerprint of the rest is kept. */
export async function shapeKey(url: string, version = 0): Promise<string> {
  const [place, query = ''] = url.startsWith('local:') || url.startsWith('saved:') ? [url] : url.split('?');
  const rest = [...new URLSearchParams(query)].filter(([name]) => !ABOUT_ME.test(name));
  const bytes = new TextEncoder().encode(`${version}|${place}|${JSON.stringify(rest)}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function createSavedShapes(blobs: Blobs): SavedShapes {
  return {
    get: async (url) => blobs.get<SongShape>('shapes', await shapeKey(url, VERSION)),
    put: async (url, shape) => blobs.put('shapes', await shapeKey(url, VERSION), shape),
  };
}
