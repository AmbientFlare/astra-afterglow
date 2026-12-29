import type {MusicServer, Song} from '../core/types';
import {pickSimilar, songName} from './queue';
import type {Storage} from './saved';

/**
 * What this person likes, worked out on the TV from what they finish and skip.
 * Plain sums that fade with time. Nothing here is sent anywhere.
 */
const DAY = 86_400_000;
const HALF_LIFE = 60 * DAY;
const KEEP = {songs: 1500, artists: 400, genres: 80};
const SAVE_AFTER_MS = 5000;
const key = (serverId: string) => `astramusic.taste.v1.${serverId}`;

/** [score when last changed, when that was, a picture, name for artists] */
type Mark = [number, number, string?, string?];
type Kind = keyof typeof KEEP;
type Marks = Record<Kind, Record<string, Mark>>;
const empty = (): Marks => ({songs: {}, artists: {}, genres: {}});

const now = (m: Mark | undefined, at: number) => (m ? m[0] * 0.5 ** (Math.max(0, at - m[1]) / HALF_LIFE) : 0);

export interface Mix {
  id: string;
  name: string;
  genre?: string;
  /** The cover of a song heard lately that belongs in it. */
  artId?: string;
}
export type Ending = 'finished' | 'skipped' | 'other';

export class Taste {
  private marks = empty();
  private serverId = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private work: Promise<unknown> = Promise.resolve();
  private ready: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: Storage,
    private readonly on: () => boolean,
    private readonly random: () => number = Math.random,
  ) {}

  /** Another server is another library, so it has a profile of its own. */
  use(serverId: string | null): Promise<void> {
    if (serverId === this.serverId) {
      return this.ready;
    }
    this.flush();
    this.marks = empty();
    this.serverId = serverId ?? '';
    if (!serverId) {
      return (this.ready = Promise.resolve());
    }
    this.ready = this.work
      .then(() => this.storage.getItem(key(serverId)))
      .then(text => {
        const saved = JSON.parse(text ?? 'null');
        if (this.serverId !== serverId || !saved) {
          return;
        }
        // Something may have been heard while this was being read.
        for (const kind of Object.keys(KEEP) as Kind[]) {
          this.marks[kind] = {...saved[kind], ...this.marks[kind]};
        }
      })
      .catch(() => undefined);
    return this.ready;
  }

  heard(song: Song, playedMs: number, ending: Ending): void {
    if (!this.on() || !this.serverId || playedMs <= 0) {
      return;
    }
    const part = song.durationMs > 0 ? playedMs / song.durationMs : 0;
    // Leaving late in a song says nothing bad about it, and neither does stopping the music.
    const points = part >= 0.8 || ending === 'finished' ? 1 : ending === 'skipped' && part < 0.35 ? -1 : part >= 0.5 ? 0.4 : 0;
    if (!points) {
      return;
    }
    this.add('songs', song.id, points);
    if (song.artistId) {
      this.add('artists', song.artistId, points > 0 ? points : points * 0.4, points > 0 ? song.artId : undefined, song.artist);
    }
    if (song.genre) {
      this.add('genres', song.genre, points > 0 ? points : points * 0.2, points > 0 ? song.artId : undefined);
    }
    this.timer ??= setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }
  private add(kind: Kind, id: string, points: number, artId?: string, name?: string): void {
    const at = Date.now();
    const list = this.marks[kind];
    const mark: Mark = [Math.round((now(list[id], at) + points) * 1000) / 1000, at];
    const [, , oldArt, oldName] = list[id] ?? [];
    if (kind !== 'songs') {
      mark.push(artId ?? oldArt ?? '', name ?? oldName ?? '');
    }
    list[id] = mark;
    const ids = Object.keys(list);
    if (ids.length > KEEP[kind] * 1.1) {
      ids
        .sort((a, b) => Math.abs(now(list[b], at)) - Math.abs(now(list[a], at)))
        .slice(KEEP[kind])
        .forEach(old => delete list[old]);
    }
  }

  /** Everyone heard or skipped here, in lower case. */
  artists(): Set<string> {
    return new Set(Object.values(this.marks.artists).map(mark => (mark[3] ?? '').trim().toLowerCase()).filter(Boolean));
  }

  /** From -1, never, to 1, a favorite. 0 for something new. */
  likes(song: Song): number {
    const at = Date.now();
    const {songs, artists, genres} = this.marks;
    const sum =
      now(songs[song.id], at) * 0.5 +
      now(song.artistId ? artists[song.artistId] : undefined, at) * 0.15 +
      now(song.genre ? genres[song.genre] : undefined, at) * 0.03 +
      (song.favorite ? 0.6 : 0);
    return Math.tanh(sum);
  }

  /** The server's order still counts most; taste moves songs up and down in it. */
  rank(songs: Song[]): Song[] {
    if (!this.on()) {
      return songs;
    }
    const at = Date.now();
    return songs
      .map((song, i) => {
        const mark = this.marks.songs[song.id];
        // Heard a moment ago is not what anyone wants next, however good it is.
        const again = mark && mark[0] > 0 && at - mark[1] < DAY ? 1 : 0;
        return {song, score: 1 - i / songs.length + this.likes(song) * 0.6 - again};
      })
      .sort((a, b) => b.score - a.score)
      .map(x => x.song);
  }

  private best(kind: Kind): string[] {
    const at = Date.now();
    const list = this.marks[kind];
    return Object.keys(list)
      .filter(id => now(list[id], at) > 0.8)
      .sort((a, b) => now(list[b], at) - now(list[a], at));
  }

  /** None until there is enough to go on: a guess after two songs would be a bad one. */
  mixes(): Mix[] {
    const artists = this.on() ? this.best('artists') : [];
    if (artists.length < 4) {
      return [];
    }
    const {artists: a, genres: g} = this.marks;
    return [
      {id: 'you', name: 'Your mix', artId: a[artists[0]][2] || undefined},
      ...this.best('genres').slice(0, 5).map(genre => ({
        id: `genre:${genre}`, name: `${genre} mix`, genre, artId: g[genre][2] || undefined,
      })),
    ];
  }

  /** Mostly what they like, with about one in five they have not heard here. */
  async build(server: MusicServer, mix: Mix, size = 50): Promise<Song[]> {
    const none = (): Song[] => [];
    let pool: Song[];
    let failure: unknown;
    const miss = (error: unknown) => {
      failure = error;
      return none();
    };
    if (mix.genre) {
      const name = mix.genre;
      const genres = await server.genres().catch(() => []);
      const genre = genres.find(g => g.name.toLowerCase() === name.toLowerCase()) ?? {id: name, name};
      pool = (await server.songs({genre, random: true, offset: 0, limit: 300})).items;
    } else {
      const artists = this.best('artists').slice(0, 24);
      const chosen = this.shuffle(artists.slice(0, 5)).slice(0, 4).concat(this.shuffle(artists.slice(5)).slice(0, 6));
      const lists = await Promise.all([
        server.songs({random: true, offset: 0, limit: 150}).then(p => p.items).catch(miss),
        ...chosen.map(id => server.topSongs({id, name: this.marks.artists[id][3] ?? ''}, 12).catch(miss)),
      ]);
      pool = lists.flat();
    }
    if (!pool.length && failure) {
      throw failure;
    }
    const seen = new Set<string>();
    pool = this.shuffle(pool).filter(s => !seen.has(songName(s)) && this.likes(s) > -0.3 && Boolean(seen.add(songName(s))));
    const known = pool.filter(s => this.likes(s) > 0.05 || this.marks.songs[s.id]);
    const fresh = pool.filter(s => !known.includes(s));
    const newOnes = fresh.splice(0, Math.max(Math.round(size / 5), size - known.length));
    const liked = this.rank(known).slice(0, size - newOnes.length);
    return pickSimilar(this.shuffle([...liked, ...newOnes]), new Set(), undefined, size);
  }
  private shuffle<T>(list: T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  flush(): void {
    if (!this.timer) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = null;
    const id = key(this.serverId);
    const text = JSON.stringify(this.marks);
    this.work = this.work.then(() => this.storage.setItem(id, text)).catch(() => undefined);
  }
  forget(serverId = this.serverId): Promise<void> {
    if (serverId === this.serverId) {
      if (this.timer) {
        clearTimeout(this.timer);
      }
      this.timer = null;
      this.marks = empty();
    }
    this.work = this.work.then(() => this.storage.removeItem(key(serverId))).catch(() => undefined);
    return this.work as Promise<void>;
  }
}
