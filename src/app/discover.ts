import type {Discover} from '../contracts';
import type {MusicServer, Song} from '../shared';
import type {Storage} from '@tv/player/saved';
import {Taste, type Ending} from '@tv/player/taste';

/** This many known songs come between two new ones. */
const BETWEEN: Record<Discover, number> = {familiar: Infinity, mix: 3, adventurous: 1};
/** With fewer artists known than this, everything is new and saying so means nothing. */
const ENOUGH = 5;
/** Skips in a row that mean: back to safer songs. */
const SKIPS = 2;
/** For this many songs. */
const CALM = 4;
const LIBRARY_MS = 3000;

export interface Discovery {
  /** Handed to the player, which says what was heard. */
  taste: Pick<Taste, 'heard' | 'rank' | 'use' | 'flush'>;
  /** Asks the server who this person played before, with any app. */
  open(server: MusicServer): void;
  /** Waits for that answer, but never long. */
  ready(): Promise<void>;
  wantsNew(): boolean;
  isNew(song: Song): boolean;
  /** From -1, skipped, to 1, a favorite. */
  likes(song: Song): number;
  /** This song was added by itself. */
  took(song: Song): void;
  /** Put in a playlist: as good as heard to the end. */
  liked(songs: Song[]): void;
  forget(): Promise<void>;
}

const nameOf = (artist: string): string => artist.trim().toLowerCase();

export function createDiscovery(storage: Storage, level: () => Discover): Discovery {
  const taste = new Taste(storage, () => true);
  /** Artists played with any app, as the server knows, and in this session. */
  let played = new Set<string>();
  let here = new Set<string>();
  let library: Promise<void> = Promise.resolve();
  let sinceNew = BETWEEN.mix - 1;
  let skips = 0;
  let calm = 0;

  const known = (): Set<string> => new Set([...played, ...here, ...taste.artists()]);
  const isNew = (song: Song): boolean => {
    const artists = known();
    return song.artist !== '' && artists.size >= ENOUGH && !artists.has(nameOf(song.artist));
  };

  const heard = (song: Song, playedMs: number, ending: Ending): void => {
    if (playedMs <= 0) return;
    taste.heard(song, playedMs, ending);
    here.add(nameOf(song.artist));
    const part = song.durationMs > 0 ? playedMs / song.durationMs : 0;
    if (ending === 'skipped' && part < 0.35) {
      skips += 1;
      if (skips >= SKIPS) calm = CALM;
    } else if (ending === 'finished' || part >= 0.5) {
      skips = 0;
    }
  };

  return {
    taste: {
      heard,
      rank: (songs) => taste.rank(songs),
      use: (serverId) => taste.use(serverId),
      flush: () => taste.flush(),
    },
    open(server) {
      const names = new Set<string>();
      played = names;
      here = new Set();
      skips = 0;
      calm = 0;
      library = server.albums({sort: 'frequent', offset: 0, limit: 500}).then(
        ({items}) => items.forEach((album) => names.add(nameOf(album.artist))),
        // Then only what was heard here counts.
        () => undefined,
      );
    },
    async ready() {
      await Promise.race([library, new Promise((done) => setTimeout(done, LIBRARY_MS))]);
    },
    wantsNew: () => calm === 0 && sinceNew >= BETWEEN[level()] && known().size >= ENOUGH,
    isNew,
    likes: (song) => taste.likes(song),
    took(song) {
      sinceNew = isNew(song) ? 0 : sinceNew + 1;
      calm = Math.max(0, calm - 1);
    },
    liked(songs) {
      for (const song of songs) heard(song, Math.max(1, song.durationMs), 'finished');
    },
    async forget() {
      here = new Set();
      await taste.forget();
    },
  };
}
