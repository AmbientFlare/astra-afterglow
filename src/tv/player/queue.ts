/** Queue rules as plain functions: nothing here knows about sound or screens. */
import type {PlayContext, QueueEntry, Song} from '../core/types';

export interface Queue {
  /** In the order it plays. */
  entries: QueueEntry[];
  /** The order before shuffling; null while not shuffled. */
  original: QueueEntry[] | null;
  /** -1 only when empty. */
  index: number;
}
export type Random = () => number;

export const emptyQueue: Queue = {entries: [], original: null, index: -1};

// Saved queues keep their keys, so a new run must not hand out the same ones.
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
let made = 0;
export const makeEntries = (songs: Song[]): QueueEntry[] => songs.map((song) => ({key: `${run}-${++made}`, song}));

const shuffled = <T>(list: T[], random: Random): T[] => {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const indexOfKey = (list: QueueEntry[], key: string) => list.findIndex((e) => e.key === key);
const insertAt = <T>(list: T[], at: number, items: T[]): T[] => list.slice(0, at).concat(items, list.slice(at));

export function startQueue(
  songs: Song[],
  o: {startIndex?: number; shuffle?: boolean},
  random: Random = Math.random,
): Queue {
  if (!songs.length) {
    return emptyQueue;
  }
  const entries = makeEntries(songs);
  const first = o.startIndex ?? (o.shuffle ? Math.floor(random() * songs.length) : 0);
  const queue = {entries, original: null, index: Math.min(Math.max(0, first), songs.length - 1)};
  return o.shuffle ? shuffleQueue(queue, random) : queue;
}

/** The current song moves to the front so that every other song still plays. */
export function shuffleQueue(q: Queue, random: Random = Math.random): Queue {
  if (q.original || !q.entries.length) {
    return q;
  }
  const rest = q.entries.filter((_, i) => i !== q.index);
  return {entries: [q.entries[q.index], ...shuffled(rest, random)], original: q.entries, index: 0};
}

export function unshuffleQueue(q: Queue): Queue {
  if (!q.original) {
    return q;
  }
  return {entries: q.original, original: null, index: indexOfKey(q.original, q.entries[q.index].key)};
}

export function insertNext(q: Queue, songs: Song[]): Queue {
  const added = makeEntries(songs);
  const current = q.entries[q.index]?.key;
  return {
    entries: insertAt(q.entries, q.index + 1, added),
    original: q.original && insertAt(q.original, indexOfKey(q.original, current) + 1, added),
    index: Math.max(0, q.index),
  };
}

export function append(q: Queue, songs: Song[]): Queue {
  const added = makeEntries(songs);
  return {
    entries: q.entries.concat(added),
    original: q.original && q.original.concat(added),
    index: Math.max(0, q.index),
  };
}

/** Removing the current song leaves the one after it current (the one before, at the end). */
export function removeKey(q: Queue, key: string): Queue {
  const at = indexOfKey(q.entries, key);
  if (at < 0) {
    return q;
  }
  const entries = q.entries.filter((e) => e.key !== key);
  if (!entries.length) {
    return emptyQueue;
  }
  return {
    entries,
    original: q.original && q.original.filter((e) => e.key !== key),
    index: Math.min(at < q.index ? q.index - 1 : q.index, entries.length - 1),
  };
}

export function jumpToKey(q: Queue, key: string): Queue {
  const index = indexOfKey(q.entries, key);
  return index < 0 || index === q.index ? q : {...q, index};
}

/** Where a press of next (1) or previous (-1) leads, or -1 for the end. */
export function step(q: Queue, by: 1 | -1, repeat: 'off' | 'all' | 'one'): number {
  const to = q.index + by;
  if (to >= 0 && to < q.entries.length) {
    return to;
  }
  return repeat === 'all' && q.entries.length ? (to + q.entries.length) % q.entries.length : -1;
}

// ---------- How songs join and how loud they are ----------
const sameAlbum = (a: Song, b: Song) =>
  a.albumId || b.albumId ? a.albumId === b.albumId : !!a.album && a.album === b.album && a.artist === b.artist;

/** True when the song is being heard as part of an album played in order. */
export function inAlbumOrder(song: Song, context: PlayContext | null, shuffle: boolean): boolean {
  return (
    !shuffle && context?.type === 'album' && (song.albumId ? song.albumId === context.id : song.album === context.name)
  );
}

const follows = (a: Song, b: Song) => {
  if (a.track === undefined || b.track === undefined || !sameAlbum(a, b)) {
    return false;
  }
  const discA = a.disc ?? 1;
  const discB = b.disc ?? 1;
  return discA === discB ? b.track === a.track + 1 : discB === discA + 1 && b.track === 1;
};

export function joinOf(
  before: Song | undefined,
  song: Song,
  context: PlayContext | null,
  shuffle: boolean,
): 'gapless' | 'crossfade' {
  if (!before) {
    return 'crossfade';
  }
  const album = inAlbumOrder(before, context, shuffle) && inAlbumOrder(song, context, shuffle);
  return album || follows(before, song) ? 'gapless' : 'crossfade';
}

export function gainOf(song: Song, evenVolume: 'off' | 'auto', albumOrder: boolean): number {
  const g = song.gain;
  if (evenVolume === 'off' || !g) {
    return 0;
  }
  const useAlbum = albumOrder ? g.albumDb !== undefined : g.trackDb === undefined;
  const db = useAlbum ? g.albumDb : g.trackDb;
  if (db === undefined || !Number.isFinite(db)) {
    return 0;
  }
  const peak = useAlbum ? g.albumPeak : g.trackPeak;
  const room = peak && peak > 0 ? -20 * Math.log10(peak) : Infinity;
  return Math.max(-30, Math.min(15, db, room));
}

// ---------- The part of the queue the engine holds ----------
export const WINDOW_BEHIND = 2;
export const WINDOW_AHEAD = 12;

export interface EngineWindow {
  /** Positions in the queue, in the order they play. */
  positions: number[];
  /** The engine holds everything, so it can loop the list by itself. */
  whole: boolean;
}
export function engineWindow(length: number, index: number, repeat: 'off' | 'all' | 'one'): EngineWindow {
  const size = WINDOW_BEHIND + 1 + WINDOW_AHEAD;
  if (length <= size) {
    return {positions: Array.from({length}, (_, i) => i), whole: true};
  }
  const positions: number[] = [];
  for (let i = index - WINDOW_BEHIND; i <= index + WINDOW_AHEAD; i++) {
    if (i >= 0 && i < length) {
      positions.push(i);
    } else if (repeat === 'all') {
      positions.push((i + length) % length);
    }
  }
  return {positions, whole: false};
}

// ---------- More like this ----------
/** The same recording often sits on several albums under different ids. */
export const songName = (s: Song) => `${s.artist}\n${s.title}`.toLowerCase();

/** New songs only, never the same artist twice in a row unless nothing else is left. */
export function pickSimilar(found: Song[], known: Set<string>, last: Song | undefined, limit: number): Song[] {
  const taken = new Set<string>();
  const pool = found.filter((s) => {
    if (known.has(s.id) || known.has(songName(s)) || taken.has(s.id) || taken.has(songName(s))) {
      return false;
    }
    taken.add(s.id).add(songName(s));
    return true;
  });
  const out: Song[] = [];
  let artist = last?.artist;
  while (pool.length && out.length < limit) {
    const at = pool.findIndex((s) => s.artist !== artist);
    if (at < 0 && out.length >= 5) {
      break;
    }
    const [song] = pool.splice(Math.max(0, at), 1);
    out.push(song);
    artist = song.artist;
  }
  return out;
}
