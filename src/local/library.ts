import type {Album, Artist, Song} from '../shared';
import type {LocalList, LocalSong} from './scan';

/** What the person did with a song, album or artist. */
export interface Mark {
  /** `<kind>:<id>` */
  id: string;
  favorite?: boolean;
  plays?: number;
  lastAt?: number;
}
/** A playlist made in the player. */
export interface OwnList {
  id: string;
  name: string;
  songs: string[];
}
export interface ShelfAlbum extends Album {
  songs: Song[];
  changed: number;
}
export interface ShelfList {
  id: string;
  name: string;
  songs: Song[];
  editable: boolean;
}
type Shelved = Artist & {albums: ShelfAlbum[]; songs: Song[]};
export interface Library {
  songs: Song[];
  byId: Map<string, Song>;
  albums: Map<string, ShelfAlbum>;
  artists: Map<string, Shelved>;
  /** By name in small letters. */
  genres: Map<string, {name: string; songs: Song[]; albums: Set<string>}>;
  /** For searching: the words of each song. */
  words: Map<string, string>;
}

const VARIOUS = 'Various Artists';
const UNKNOWN = 'Unknown artist';
const order = new Intl.Collator(undefined, {sensitivity: 'base', numeric: true});
export const byName = (a: string, b: string): number => order.compare(a, b);
/** Small letters without accents, so that "beyonce" finds "Beyoncé". */
export const simple = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** For files without tags, the names of the file and its folders tell a lot. */
function guess(song: LocalSong): {title: string; artist: string; album: string; track?: number} {
  const parts = song.id.split('/').slice(1);
  const file = (parts.pop() ?? '').replace(/\.[^.]+$/, '');
  const numbered = /^(\d{1,3})(?:\s*[._-]\s*|\s+)(.+)$/.exec(file);
  let title = (numbered?.[2] ?? file).replaceAll('_', ' ');
  let artist = song.artist ?? song.albumArtist;
  if (artist === undefined && song.title === undefined) {
    const two = /^(.+?) - (.+)$/.exec(title);
    if (two) [, artist, title] = two;
  }
  return {
    title: song.title ?? title,
    artist: artist ?? (parts.length > 1 ? parts[parts.length - 2] : UNKNOWN),
    album: song.album ?? parts[parts.length - 1] ?? '',
    track: song.track ?? (numbered && song.title === undefined ? Number(numbered[1]) : undefined),
  };
}

export function buildLibrary(found: LocalSong[], marks: Map<string, Mark>): Library {
  const named = found.map((song) => ({song, ...guess(song)}));
  // An album in one folder by several people, with no word on whose album it is.
  const people = new Map<string, Set<string>>();
  const place = (one: (typeof named)[number]): string =>
    `${one.song.id.slice(0, one.song.id.lastIndexOf('/'))}|${simple(one.album)}`;
  for (const one of named) {
    if (one.song.albumArtist !== undefined) continue;
    const at = place(one);
    people.set(at, (people.get(at) ?? new Set()).add(simple(one.artist)));
  }
  const lib: Library = {
    songs: [], byId: new Map(), albums: new Map(), artists: new Map(), genres: new Map(), words: new Map(),
  };
  const liked = (kind: string, id: string): boolean => marks.get(`${kind}:${id}`)?.favorite === true;
  const artistAt = (name: string): Shelved => {
    const id = simple(name);
    const known = lib.artists.get(id);
    if (known) return known;
    const made: Shelved = {id, name, favorite: liked('artist', id), albums: [], songs: []};
    lib.artists.set(id, made);
    return made;
  };

  for (const one of named) {
    const {song: s, title, artist, album} = one;
    const mixed = s.mixed === true || (people.get(place(one))?.size ?? 0) > 1;
    const owner = s.albumArtist ?? (mixed ? VARIOUS : artist);
    const albumId = album === '' ? undefined : `${simple(owner)}|${simple(album)}`;
    const performer = artistAt(artist);
    const gain = {trackDb: s.trackDb, albumDb: s.albumDb, trackPeak: s.trackPeak, albumPeak: s.albumPeak};
    const song: Song = {
      id: s.id, title, artist, artistId: performer.id, album, albumId, track: one.track, disc: s.disc,
      durationMs: Math.round(s.durationMs ?? 0), codec: s.codec, container: s.id.slice(s.id.lastIndexOf('.') + 1).toLowerCase(),
      channels: s.channels, genre: s.genres?.[0], artId: s.artId, favorite: liked('song', s.id),
      gain: s.trackDb === undefined && s.albumDb === undefined ? undefined : gain,
    };
    if (s.durationMs) song.bitRate = Math.round((s.size * 8) / s.durationMs);
    lib.songs.push(song);
    lib.byId.set(song.id, song);
    lib.words.set(song.id, simple(`${title} ${artist} ${album}`));
    performer.songs.push(song);
    if (albumId !== undefined) {
      const main = artistAt(owner);
      let shelf = lib.albums.get(albumId);
      if (shelf === undefined) {
        shelf = {
          id: albumId, name: album, artist: owner, artistId: main.id, songs: [], changed: 0, durationMs: 0,
          favorite: liked('album', albumId),
        };
        lib.albums.set(albumId, shelf);
        main.albums.push(shelf);
      }
      shelf.songs.push(song);
      shelf.year ??= s.year;
      shelf.genre ??= song.genre;
      shelf.artId ??= song.artId;
      shelf.changed = Math.max(shelf.changed, s.changed);
      shelf.durationMs! += song.durationMs;
    }
    for (const name of s.genres ?? []) {
      const key = simple(name);
      const genre = lib.genres.get(key) ?? {name, songs: [], albums: new Set<string>()};
      lib.genres.set(key, genre);
      genre.songs.push(song);
      if (albumId !== undefined) genre.albums.add(albumId);
    }
  }

  for (const shelf of lib.albums.values()) {
    shelf.songs.sort((a, b) => (a.disc ?? 1) - (b.disc ?? 1) || (a.track ?? 999) - (b.track ?? 999) || byName(a.title, b.title));
    shelf.songCount = shelf.songs.length;
    for (const song of shelf.songs) song.artId ??= shelf.artId;
  }
  for (const [id, artist] of lib.artists) {
    artist.albums.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || byName(a.name, b.name));
    artist.albumCount = artist.albums.length;
    artist.artId = artist.albums.find((one) => one.artId)?.artId ?? artist.songs.find((one) => one.artId)?.artId;
    if (artist.albums.length + artist.songs.length === 0) lib.artists.delete(id);
  }
  lib.songs.sort((a, b) => byName(a.title, b.title) || byName(a.artist, b.artist));
  return lib;
}

/** The songs a playlist file means. Its paths can come from another computer. */
export function songsInList(list: LocalList, lib: Library): Song[] {
  const [folder, ...dirs] = list.id.split('/').slice(0, -1);
  return list.text.split(/\r?\n/).flatMap((raw) => {
    const line = raw.replace(/^\ufeff/, '').trim().replaceAll('\\', '/');
    if (line === '' || line.startsWith('#')) return [];
    const path = [...dirs];
    for (const part of line.split('/')) {
      if (part === '..') path.pop();
      else if (part !== '.' && part !== '') path.push(part);
    }
    const parts = line.split('/').filter((part) => part !== '' && part !== '..' && part !== '.');
    const tries = [path, ...parts.map((_, i) => parts.slice(i))];
    const hit = tries.map((one) => lib.byId.get(`${folder}/${one.join('/')}`)).find((song) => song !== undefined);
    return hit === undefined ? [] : [hit];
  });
}
