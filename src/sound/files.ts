/** Songs fetched whole, so that bad Wi-Fi cannot interrupt one that has started. */
export interface SongFiles {
  /** The songs to have, the most urgent first. Everything else is let go, except `keep`. */
  want(songs: SongAddress[], keep: string[]): void;
  look(url: string): SongFile | undefined;
}
export interface SongAddress {
  url: string;
  headers?: Record<string, string>;
}
export interface SongFile {
  /** Where the sound can be played from, once it is here. */
  src: string;
  /** Why it will never come. */
  error: string;
  /** The server is not answering; still trying. */
  trouble: boolean;
}

export const RETRY_MS = 2000;
/** No sound data for this long means the connection is dead. */
export const STALL_MS = 15_000;
export const REFUSED = 'The server refused to send the song.';
const MISSING = 'The server could not find the song.';
const GONE = 'The song is no longer on this computer.';
const ASK_AGAIN = 'Astra Afterglow may not open your music folder right now. Allow it in Settings, under Music folders.';

/** Never worth asking again. */
class Final extends Error {}

/** Some servers say "no" with a normal reply that holds words, not sound. */
async function readRefusal(res: Response): Promise<Final> {
  const words = await res.text();
  return new Final(/code"?\s*[:=]\s*"?(4\d|50)\b/.test(words) ? REFUSED : MISSING);
}

async function download(song: SongAddress, abort: AbortController, get: typeof fetch): Promise<Blob> {
  let stall = setTimeout(() => abort.abort(), STALL_MS);
  try {
    const res = await get(song.url, {headers: song.headers, credentials: 'omit', signal: abort.signal});
    if (res.status === 401 || res.status === 403) throw new Final(REFUSED);
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) throw new Final(MISSING);
    if (!res.ok || res.body === null) throw new Error('no sound yet');
    const type = res.headers.get('content-type') ?? '';
    if (/json|xml|^text\//.test(type)) throw await readRefusal(res);
    const reader = res.body.getReader();
    const parts: BlobPart[] = [];
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      parts.push(value);
      clearTimeout(stall);
      stall = setTimeout(() => abort.abort(), STALL_MS);
    }
    if (parts.length === 0) throw new Final(MISSING);
    return new Blob(parts, {type});
  } finally {
    clearTimeout(stall);
  }
}

export function createSongFiles(deps: {
  /** A song on this computer, by its `saved:` or `local:` address. */
  kept(url: string): Promise<Blob | undefined>;
  get?: typeof fetch;
}): SongFiles {
  const get: typeof fetch = deps.get ?? ((...args) => fetch(...args));
  const all = new Map<string, SongFile & {song: SongAddress; busy: boolean; dropped: boolean; abort: AbortController | null}>();
  let order: string[] = [];

  async function bring(url: string): Promise<void> {
    const file = all.get(url);
    if (file === undefined) return;
    file.busy = true;
    try {
      let blob: Blob | undefined;
      if (/^(saved|local):/.test(url)) {
        blob = await deps.kept(url).catch((e: unknown) => {
          if (e instanceof DOMException && e.name === 'NotAllowedError') throw new Final(ASK_AGAIN);
          throw e;
        });
        if (blob === undefined) throw new Final(GONE);
      } else {
        file.abort = new AbortController();
        blob = await download(file.song, file.abort, get);
      }
      if (file.dropped) return;
      file.src = URL.createObjectURL(blob);
      file.trouble = false;
    } catch (e) {
      if (file.dropped) return;
      if (e instanceof Final) {
        file.error = e.message;
      } else {
        file.trouble = true;
        await new Promise((done) => setTimeout(done, RETRY_MS));
        if (!file.dropped) return bring(url);
        return;
      }
    }
    file.busy = false;
    next();
  }

  /** The most urgent song starts at once; the others take turns. */
  function next(): void {
    order.forEach((url, i) => {
      const file = all.get(url);
      if (file === undefined || file.busy || file.src !== '' || file.error !== '') return;
      if (i === 0 || ![...all.values()].some((other) => other.busy)) void bring(url);
    });
  }

  return {
    want(songs, keep) {
      order = songs.map((song) => song.url);
      for (const [url, file] of all) {
        if (order.includes(url) || (file.src !== '' && keep.includes(file.src))) continue;
        file.dropped = true;
        file.abort?.abort();
        if (file.src !== '') URL.revokeObjectURL(file.src);
        all.delete(url);
      }
      for (const song of songs) {
        if (!all.has(song.url)) {
          all.set(song.url, {song, src: '', error: '', trouble: false, busy: false, dropped: false, abort: null});
        }
      }
      next();
    },
    look: (url) => all.get(url),
  };
}
