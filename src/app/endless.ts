import type {Genre, MusicServer, Song} from '../shared';
import type {Discovery} from './discover';

/** How a song feels, from listening to its first part. */
export interface Feel {
  /** Milliseconds from beat to beat; 0 when there is no clear beat. */
  everyMs: number;
  loud: number;
}

export interface FindDeps {
  server: MusicServer;
  /** Songs kept on this computer, for when the server cannot be reached. */
  saved(): Promise<Song[]>;
  feel?: (song: Song) => Promise<Feel | null>;
  /** What this person knows and likes. */
  discovery?: Discovery;
}

/** The next song, if it were needed now. */
export interface Pick {
  song: Song;
  /** `best` was listened to, `good` is a close match, `any` only keeps the music going. */
  how: 'best' | 'good' | 'any';
}

const ASK = 60;
/** This many are listened to, and the best one is taken. */
const TRY = 8;
/** At most this many related genres are asked for. */
const RELATED = 4;
const AT_ONCE = 3;
/** A song played this recently is not played again, even when everything was heard. */
const RECENT = 10;
/** Skipped often enough not to be picked by itself. */
const DISLIKED = -0.3;
/** With fewer artists than this to go round, the same few would play all night. */
const VARIETY = 3;

const nameOf = (s: Song): string => `${s.artist}\n${s.title}`.toLowerCase();

const wordsOf = (genre: string): string[] => genre.toLowerCase().split(/[^\p{L}\p{N}&]+/u).filter((w) => w.length > 2);

/** "Celtic Punk" is related to "Pop Punk". */
export function related(genre: string, all: Genre[]): Genre[] {
  const words = wordsOf(genre);
  return all.filter((g) => g.name.toLowerCase() !== genre.toLowerCase() && wordsOf(g.name).some((w) => words.includes(w)));
}

/** 0 is the same feel. Half and double speed count as the same speed, as on a dance floor. */
export function feelGap(a: Feel | null | undefined, b: Feel | null | undefined): number {
  if (!a || !b) return 0.2;
  const octaves = a.everyMs > 0 && b.everyMs > 0 ? Math.log2(a.everyMs / b.everyMs) : 0.12;
  const loudness = a.loud > 0 && b.loud > 0 ? Math.abs(Math.log2(a.loud / b.loud)) : 1;
  return Math.abs(octaves - Math.round(octaves)) + Math.min(2, loudness) * 0.08;
}

/** Finds the one song that goes best after the last one. */
export function createFinder(d: FindDeps): {
  /** Calls `on` with any song at once, then with better ones as it finds them. */
  find(queue: Song[], on: (pick: Pick) => void, signal: AbortSignal): Promise<void>;
  /** This song was used, so it is not picked again. */
  used(song: Song): void;
} {
  const heard = new Set<string>();
  const isHeard = (s: Song): boolean => heard.has(s.id) || heard.has(nameOf(s));
  const feels = new Map<string, Promise<Feel | null>>();
  const feelOf = (song: Song): Promise<Feel | null> => {
    const known = feels.get(song.id);
    if (known) return known;
    const asked = (d.feel?.(song) ?? Promise.resolve(null)).catch(() => null);
    feels.set(song.id, asked);
    return asked;
  };

  /** Closest first: the server's similar songs, the genre, related genres, anything, then this computer. */
  const sourcesFor = (seed: Song): (() => Promise<Song[]>)[] => {
    const {server} = d;
    const {genre} = seed;
    const random = {random: true, offset: 0, limit: ASK};
    return [
      () => server.similar(seed, ASK),
      async () => {
        if (!genre) return [];
        const genres = await server.genres().catch(() => []);
        const own = genres.find((g) => g.name.toLowerCase() === genre.toLowerCase()) ?? {id: genre, name: genre};
        return (await server.songs({...random, genre: own})).items;
      },
      async () => {
        const near = genre ? related(genre, await server.genres()) : [];
        // Another few each time, so that the music keeps moving.
        const some = near.map((g) => ({g, at: Math.random()})).sort((a, b) => a.at - b.at).slice(0, RELATED);
        const pages = await Promise.all(some.map(({g}) => server.songs({...random, limit: 10, genre: g})));
        return Array.from({length: 10}, (_, i) => pages.flatMap((page) => page.items.slice(i, i + 1))).flat();
      },
      async () => (await server.songs(random)).items,
      () => d.saved(),
    ];
  };

  /** The best of a few, by listening to them. The server's own order still counts a little. */
  const best = async (seed: Song, some: Song[], signal: AbortSignal): Promise<Song> => {
    const got = new Map<string, Feel | null>();
    const todo = [seed, ...some];
    const listen = async (): Promise<void> => {
      for (let one = todo.shift(); one !== undefined && !signal.aborted; one = todo.shift()) got.set(one.id, await feelOf(one));
    };
    await Promise.all(Array.from({length: AT_ONCE}, listen));
    const score = (song: Song, i: number): number =>
      feelGap(got.get(seed.id), got.get(song.id)) +
      (seed.genre && song.genre && seed.genre.toLowerCase() !== song.genre.toLowerCase() ? 0.15 : 0) +
      // Or one band would go on all night.
      (song.artist === seed.artist ? 0.3 : 0) +
      (d.discovery?.isNew(song) && !d.discovery.wantsNew() ? 0.2 : 0) -
      (d.discovery?.likes(song) ?? 0) * 0.15 +
      i * 0.004;
    return some.map((song, i) => ({song, score: score(song, i)})).sort((a, b) => a.score - b.score)[0].song;
  };

  /** Closest first, without what was skipped, and with the known ones or the new ones in front. */
  const sorted = (found: Song[], seed: Song, wantsNew: boolean): Song[] => {
    const {discovery} = d;
    const fine = discovery ? found.filter((s) => discovery.likes(s) > DISLIKED) : found;
    const all = fine.length > 0 ? fine : found;
    const others = all.filter((s) => s.artist !== seed.artist);
    const first = discovery ? others.filter((s) => discovery.isNew(s) === wantsNew) : [];
    const enough = wantsNew ? first.length > 0 : new Set(first.map((s) => s.artist)).size >= VARIETY;
    if (wantsNew && enough) return first;
    const rest = all.filter((s) => s.artist === seed.artist);
    return enough ? [...first, ...others.filter((s) => !first.includes(s)), ...rest] : [...others, ...rest];
  };

  const used = (song: Song): void => void heard.add(song.id).add(nameOf(song));
  const oneOf = (songs: Song[]): Song | undefined => songs[Math.floor(Math.random() * songs.length)];

  return {
    used,
    async find(queue, on, signal) {
      const seed = queue[queue.length - 1];
      queue.forEach(used);
      // Everything has been played, or nothing can be reached: go round again rather than fall silent.
      const again = (more: Song[]): Song => {
        const recent = new Set(queue.slice(-RECENT).map((s) => s.id));
        const last = (song: Song): number => queue.map((s) => s.id).lastIndexOf(song.id);
        // With only a handful of songs, the one played longest ago.
        const oldest = [...more, ...queue].reduce((one, other) => (last(other) < last(one) ? other : one));
        return oneOf([...more, ...queue].filter((s) => !recent.has(s.id))) ?? oldest;
      };
      const kept = await d.saved().catch(() => []);
      if (signal.aborted) return;
      on({song: oneOf(kept.filter((s) => !isHeard(s))) ?? again(kept), how: 'any'});
      await d.discovery?.ready();
      if (signal.aborted) return;
      const wantsNew = d.discovery?.wantsNew() ?? false;
      const fits = (s: Song): boolean => s.artist !== seed.artist && (!wantsNew || d.discovery?.isNew(s) === true);
      const all: Song[] = [];
      let found: Song[] = [];
      for (const [i, source] of sourcesFor(seed).entries()) {
        // A closer match beats a random song, as long as it is not all one artist.
        if (i < 3 ? found.some(fits) : found.length > 0) break;
        all.push(...(await source().catch(() => [])));
        if (signal.aborted) return;
        found = all.filter((s) => !isHeard(s));
      }
      if (found.length === 0) return on({song: again(all), how: 'any'});
      const some = sorted(found, seed, wantsNew).slice(0, TRY);
      const listening = d.feel !== undefined && some.length > 1;
      on({song: some[0], how: listening ? 'good' : 'best'});
      if (!listening) return;
      const song = await best(seed, some, signal);
      if (!signal.aborted) on({song, how: 'best'});
    },
  };
}
