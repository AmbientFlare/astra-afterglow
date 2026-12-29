import type {MusicServer, Playlist, Song} from '../shared';
import type {SavedPlaylist} from '../contracts';
import type {Blobs} from './blobs';

export type Progress = {done: number; total: number; failed: number};
/** A download that brings nothing for this long is given up. */
export const STALL_MS = 30_000;
const STOPPED = 'Stopped before this song was saved.';
export const FULL = 'This computer is out of space for songs.';

export interface EventSaver {
  save(server: MusicServer, playlist: Playlist, songs: Song[], on: (p: Progress) => void, signal?: AbortSignal): Promise<SavedPlaylist>;
  list(serverId: string): Promise<SavedPlaylist[]>;
  remove(id: string): Promise<void>;
}

const isQuota = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as DOMException).name === 'QuotaExceededError';

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** True when the reply cannot be a sound: an error page or nothing at all. */
const noSound = (res: Response): boolean => {
  if (!res.ok) return true;
  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  return ct.includes('json') || ct.includes('xml') || ct.startsWith('text/');
};

/** Aborts when nothing arrives for a while, or when the person stops it. */
function watchdog(stop?: AbortSignal): {signal: AbortSignal; good(): void; end(): void} {
  const own = new AbortController();
  const abort = (): void => own.abort();
  stop?.addEventListener('abort', abort);
  let timer = setTimeout(abort, STALL_MS);
  return {
    signal: own.signal,
    good() {
      clearTimeout(timer);
      timer = setTimeout(abort, STALL_MS);
    },
    end() {
      clearTimeout(timer);
      stop?.removeEventListener('abort', abort);
    },
  };
}

async function readAll(res: Response, onPart: () => void): Promise<Blob> {
  if (res.body === null) return res.blob();
  const parts: BlobPart[] = [];
  const reader = res.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    onPart();
    parts.push(part.value as Uint8Array<ArrayBuffer>);
  }
  return new Blob(parts, {type: res.headers.get('content-type') ?? ''});
}

export function createEventSaver(
  blobs: Blobs,
  canPlay: (codec: string, container: string) => boolean,
  get: typeof fetch = (...args) => fetch(...args),
): EventSaver {
  /** One sound, tried twice: a bad reply is retried, then named and carried on. */
  async function fetchSound(url: string, headers: Record<string, string> | undefined, signal?: AbortSignal): Promise<Blob> {
    let last = 'The server sent no sound.';
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal?.aborted) throw new Error(STOPPED);
      const watch = watchdog(signal);
      try {
        const res = await get(url, {headers, credentials: 'omit', signal: watch.signal});
        if (noSound(res)) {
          last = res.ok ? 'The server sent no sound.' : `The server answered ${res.status}.`;
          continue;
        }
        const blob = await readAll(res, watch.good);
        if (blob.size === 0) {
          last = 'The server sent no sound.';
          continue;
        }
        return blob;
      } catch (e) {
        last = signal?.aborted ? STOPPED : watch.signal.aborted ? 'The server stopped answering.' : reasonOf(e);
      } finally {
        watch.end();
      }
    }
    throw new Error(last);
  }

  /** A missing cover never fails the song, and each cover is kept once. */
  async function saveCover(server: MusicServer, song: Song, serverId: string, signal?: AbortSignal): Promise<void> {
    if (!song.artId) return;
    const key = `${serverId}/${song.artId}`;
    try {
      if ((await blobs.get('art', key)) !== undefined) return;
      const stop = AbortSignal.timeout(STALL_MS);
      const res = await get(server.artUrl(song.artId, 800), {
        credentials: 'omit',
        signal: signal ? AbortSignal.any([stop, signal]) : stop,
      });
      if (noSound(res)) return;
      const blob = await res.blob();
      if (blob.size > 0) await blobs.put('art', key, blob);
    } catch {
      // The song is already saved; a missing cover changes nothing.
    }
  }

  return {
    async save(server: MusicServer, playlist: Playlist, songs: Song[], on: (p: Progress) => void, signal?: AbortSignal): Promise<SavedPlaylist> {
      const serverId = server.profile.id;
      const kept: Song[] = [];
      const failed: Array<{title: string; reason: string}> = [];
      let diskFull = false;
      for (const song of songs) {
        const key = `${serverId}/${song.id}`;
        if ((await blobs.get('songs', key)) !== undefined) {
          // Already saved: kept whatever the disk does, and a missing cover is tried unless the disk is full.
          if (!diskFull && !signal?.aborted) await saveCover(server, song, serverId, signal);
          kept.push(song);
          on({done: kept.length, total: songs.length, failed: failed.length});
          continue;
        }
        if (diskFull || signal?.aborted) {
          failed.push({title: song.title, reason: diskFull ? FULL : STOPPED});
          on({done: kept.length, total: songs.length, failed: failed.length});
          continue;
        }
        try {
          const source = server.stream(song, canPlay);
          const blob = await fetchSound(source.url, source.headers, signal);
          await blobs.put('songs', key, blob);
          await saveCover(server, song, serverId, signal);
          kept.push(song);
        } catch (e) {
          if (isQuota(e)) diskFull = true;
          failed.push({title: song.title, reason: isQuota(e) ? FULL : reasonOf(e)});
        }
        on({done: kept.length, total: songs.length, failed: failed.length});
      }
      const saved: SavedPlaylist = {
        id: `${serverId}/${playlist.id}`,
        serverId,
        name: playlist.name,
        songs: kept,
        failed,
        savedAt: Date.now(),
      };
      await blobs.put('playlists', saved.id, saved);
      return saved;
    },

    async list(serverId: string): Promise<SavedPlaylist[]> {
      const all = await blobs.all<SavedPlaylist>('playlists');
      return all.filter((p) => p.serverId === serverId);
    },

    async remove(id: string): Promise<void> {
      const all = await blobs.all<SavedPlaylist>('playlists');
      const gone = all.find((p) => p.id === id);
      await blobs.remove('playlists', id);
      if (gone === undefined) return;
      // Only the removed playlist's own songs and covers are candidates.
      const neededSongs = new Set<string>();
      const neededArt = new Set<string>();
      for (const p of all) {
        if (p.id === id) continue;
        for (const s of p.songs) {
          neededSongs.add(`${p.serverId}/${s.id}`);
          if (s.artId) neededArt.add(`${p.serverId}/${s.artId}`);
        }
      }
      for (const s of gone.songs) {
        if (!neededSongs.has(`${gone.serverId}/${s.id}`)) await blobs.remove('songs', `${gone.serverId}/${s.id}`);
      }
      for (const s of gone.songs) {
        if (s.artId && !neededArt.has(`${gone.serverId}/${s.artId}`)) await blobs.remove('art', `${gone.serverId}/${s.artId}`);
      }
    },
  };
}