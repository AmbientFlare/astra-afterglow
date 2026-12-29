import type {SongShape} from '../sound/shape';
import type {Blobs} from './blobs';
import {shapeKey} from './savedShapes';
import {createStore, type Store} from './store';

/** A place in a song to jump to. */
export interface Cue {
  ms: number;
  name: string;
  color: string;
}
/** What somebody marked or corrected in a song. */
export interface Marks {
  /** Always CUES long; null is an empty button. */
  cues: Array<Cue | null>;
  /** Beats per minute, where the song was counted wrong. */
  bpm?: number;
  /** Moves the beats this much later. */
  shiftMs?: number;
}
export const CUES = 8;
export const NO_MARKS: Marks = {cues: Array.from({length: CUES}, () => null)};

export interface SongMarks {
  /** Goes up when something was marked or read. */
  changed: Store<{times: number}>;
  /** Empty until it was read, which it starts to do. */
  get(url: string): Marks;
  set(url: string, patch: Partial<Marks>): Promise<void>;
}

const good = (saved: Marks | undefined): Marks => ({
  ...NO_MARKS,
  ...saved,
  cues: NO_MARKS.cues.map((_, i) => saved?.cues?.[i] ?? null),
});

export function createSongMarks(blobs: Blobs): SongMarks {
  const known = new Map<string, Marks>();
  const reading = new Map<string, Promise<void>>();
  const changed = createStore({times: 0});
  const tell = (): void => changed.set({times: changed.get().times + 1});
  const read = (url: string): Promise<void> => {
    const before = reading.get(url);
    if (before !== undefined) return before;
    const work = (async () => {
      const saved = await blobs.get<Marks>('marks', await shapeKey(url)).catch(() => undefined);
      known.set(url, good(saved));
      if (saved !== undefined) tell();
    })();
    reading.set(url, work);
    return work;
  };
  return {
    changed,
    get(url) {
      if (url !== '' && !known.has(url)) void read(url);
      return known.get(url) ?? NO_MARKS;
    },
    async set(url, patch) {
      await read(url);
      const next = {...known.get(url)!, ...patch};
      known.set(url, next);
      tell();
      await blobs.put('marks', await shapeKey(url), next);
    },
  };
}

/** The song as it was heard, with somebody's corrections on top. */
export function corrected(shape: SongShape, {bpm, shiftMs = 0}: Marks): SongShape {
  if (bpm === undefined && shiftMs === 0) return shape;
  const fix = (beat: SongShape['first'], other: SongShape['first']): SongShape['first'] => {
    const from = beat ?? (bpm === undefined ? null : (other ?? {atMs: shape.startMs, everyMs: 0}));
    return from && {atMs: from.atMs + shiftMs, everyMs: bpm === undefined ? from.everyMs : 60_000 / bpm};
  };
  return {...shape, first: fix(shape.first, shape.last), last: fix(shape.last, shape.first)};
}
