import type {MusicServer, Song} from '../shared';

/** An album with songs that have no genre, and what they could be. */
export interface Untagged {
  key: string;
  album: string;
  artist: string;
  albumId?: string;
  songs: Song[];
  /** Empty when there is no good guess. */
  genre: string;
  why: string;
  /** Going by songs that go together: worth a look before it is saved. */
  unsure: boolean;
}

export interface Look {
  albums: Untagged[];
  /** The genres of the library, most used first. */
  genres: string[];
}

const PAGE = 500;
/** This share of the tagged songs has to agree. */
const AGREE = 0.6;
const SIMILAR = 30;
const SIMILAR_AGREE = 0.5;
const SIMILAR_LEAST = 4;
/** Some servers answer with random songs: a guess has to stand out from the library as a whole. */
const STANDS_OUT = 2.5;
const EMPTY_WORDS = /^(|other|unknown|misc|none|genre|music|\d+)$/i;

type Votes = Map<string, number>;

const genreOf = (song: Song): string => {
  const genre = song.genre?.trim() ?? '';
  return EMPTY_WORDS.test(genre) ? '' : genre;
};
const vote = (votes: Votes | undefined, genre: string): Votes => {
  const next = votes ?? new Map<string, number>();
  if (genre !== '') next.set(genre, (next.get(genre) ?? 0) + 1);
  return next;
};
const ranked = (votes: Votes): string[] => [...votes].sort((a, b) => b[1] - a[1]).map(([genre]) => genre);
const total = (votes: Votes): number => [...votes.values()].reduce((sum, n) => sum + n, 0);

function winner(votes: Votes | undefined, least: number, agree: number): string {
  if (votes === undefined) return '';
  const [first] = ranked(votes);
  const count = votes.get(first) ?? 0;
  return count >= least && count / total(votes) >= agree ? first : '';
}

export async function allSongs(server: MusicServer, step: (count: number) => void, go: () => boolean): Promise<Song[]> {
  const found = new Map<string, Song>();
  for (let offset = 0; go(); offset += PAGE) {
    const page = await server.songs({offset, limit: PAGE});
    page.items.forEach((song) => found.set(song.id, song));
    step(found.size);
    if (!page.hasMore || page.items.length === 0) break;
  }
  return [...found.values()];
}

const albumKey = (song: Song): string => song.albumId || `${song.artist}\n${song.album}`;

/** Guesses from what the library already says: the rest of the album first, then the artist. */
export function guessFromLibrary(songs: Song[]): Look {
  const all: Votes = new Map();
  const byAlbum = new Map<string, Votes>();
  const byArtist = new Map<string, Votes>();
  const albums = new Map<string, Untagged>();
  for (const song of songs) {
    const key = albumKey(song);
    const artist = song.artist.toLowerCase();
    const genre = genreOf(song);
    vote(all, genre);
    byAlbum.set(key, vote(byAlbum.get(key), genre));
    byArtist.set(artist, vote(byArtist.get(artist), genre));
    if ((song.genre?.trim() ?? '') !== '') continue;
    const row = albums.get(key);
    if (row !== undefined) row.songs.push(song);
    else {
      const {album, albumId} = song;
      albums.set(key, {key, album, albumId, artist: song.artist, songs: [song], genre: '', why: '', unsure: false});
    }
  }
  for (const row of albums.values()) {
    const album = winner(byAlbum.get(row.key), 1, AGREE);
    const artist = winner(byArtist.get(row.artist.toLowerCase()), 2, AGREE);
    if (album !== '') Object.assign(row, {genre: album, why: 'Like the rest of the album'});
    else if (artist !== '') Object.assign(row, {genre: artist, why: `Like your other songs by ${row.artist}`});
  }
  return {albums: [...albums.values()], genres: ranked(all)};
}

/** For the artists that are left: what are the songs that go with theirs? One question for each artist. */
export async function guessFromSimilar(
  server: Pick<MusicServer, 'similar'>,
  songs: Song[],
  albums: Untagged[],
  step: (left: number) => void,
  go: () => boolean,
): Promise<Untagged[]> {
  const all: Votes = new Map();
  songs.forEach((song) => vote(all, genreOf(song)));
  const artists = [...new Set(albums.filter((row) => row.genre === '').map((row) => row.artist))];
  const found = new Map<string, string>();
  for (const [i, artist] of artists.entries()) {
    if (!go()) break;
    step(artists.length - i);
    const row = albums.find((a) => a.artist === artist && a.genre === '');
    if (row === undefined) continue;
    const similar = await server.similar(row.songs[0], SIMILAR).catch(() => []);
    const votes: Votes = new Map();
    similar.filter((song) => song.artist !== artist).forEach((song) => vote(votes, genreOf(song)));
    const genre = winner(votes, SIMILAR_LEAST, SIMILAR_AGREE);
    const share = (v: Votes): number => (v.get(genre) ?? 0) / total(v);
    if (genre !== '' && share(votes) >= STANDS_OUT * share(all)) found.set(artist, genre);
  }
  return albums.map((row) => {
    const genre = row.genre === '' ? found.get(row.artist) : undefined;
    return genre === undefined ? row : {...row, genre, why: 'Like songs that go with it', unsure: true};
  });
}
