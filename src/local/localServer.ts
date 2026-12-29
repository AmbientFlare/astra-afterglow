import {ServerError, type MusicServer, type Page, type ServerProfile, type Song} from '../shared';
import {byName, simple, type Library, type Mark, type OwnList, type ShelfAlbum, type ShelfList} from './library';

export const LOCAL: ServerProfile = {
  id: 'local', kind: 'local', product: 'Music on this computer', baseUrl: '', userName: '', deviceId: '',
  secret: {type: 'apiKey', key: ''}, extensions: [],
};
/** Addresses of songs in a music folder start like this. */
export const LOCAL_SONG = 'local:';

export interface Shelf {
  /** Answers once the library was read from the disk. */
  library(): Promise<Library>;
  lists(): Promise<ShelfList[]>;
  marks: Map<string, Mark>;
  mark(id: string, change: Partial<Mark>): Promise<void>;
  saveList(list: OwnList): Promise<void>;
  removeList(id: string): Promise<void>;
}

const page = <T>(all: T[], offset: number, limit: number): Page<T> => ({
  items: all.slice(offset, offset + limit),
  total: all.length,
  hasMore: offset + limit < all.length,
});

function shuffled<T>(all: T[], most: number): T[] {
  const some = all.slice();
  const n = Math.min(most, some.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(Math.random() * (some.length - i));
    [some[i], some[j]] = [some[j], some[i]];
  }
  return some.slice(0, n);
}

function need<T>(one: T | undefined, what: string): T {
  if (one === undefined) throw new ServerError('notFound', `This ${what} is no longer on this computer.`);
  return one;
}

/** Answers for the music folders the way a music server does, so every screen works with both. */
export function createLocalServer(d: Shelf): MusicServer {
  const lastAt = (one: ShelfAlbum): number => d.marks.get(`album:${one.id}`)?.lastAt ?? 0;
  const plays = (kind: string, id: string): number => d.marks.get(`${kind}:${id}`)?.plays ?? 0;
  const listAt = async (id: string): Promise<ShelfList> => need((await d.lists()).find((one) => one.id === id), 'playlist');
  const info = (one: ShelfList) => ({
    id: one.id, name: one.name, editable: one.editable, songCount: one.songs.length,
    durationMs: one.songs.reduce((sum, song) => sum + song.durationMs, 0),
    artId: one.songs.find((song) => song.artId !== undefined)?.artId,
  });
  const save = (one: ShelfList, songs: Song[], name = one.name): Promise<void> => {
    if (!one.editable) throw new ServerError('unsupported', 'This playlist is a file in your music folder. It cannot be changed here.');
    return d.saveList({id: one.id, name, songs: songs.map((song) => song.id)});
  };
  const taken = async (id: string, song: Song, at: number): Promise<{list: ShelfList; songs: Song[]}> => {
    const list = await listAt(id);
    if (list.songs[at]?.id !== song.id) throw new ServerError('server', 'The playlist has changed. Open it again.');
    return {list, songs: list.songs.filter((_, i) => i !== at)};
  };

  return {
    profile: LOCAL,
    async artists(offset, limit) {
      const all = [...(await d.library()).artists.values()].filter((one) => one.albums.length > 0);
      return page(all.sort((a, b) => byName(a.name, b.name)), offset, limit);
    },
    async artist(id) {
      const lib = await d.library();
      const {songs, albums, ...artist} = need(lib.artists.get(id), 'artist');
      const on = new Set(songs.map((song) => song.albumId));
      const guest = [...on].flatMap((one) => lib.albums.get(one ?? '') ?? []).filter((one) => !albums.includes(one));
      return {artist, albums: [...albums, ...guest]};
    },
    async topSongs(artist, limit) {
      const songs = (await d.library()).artists.get(artist.id)?.songs ?? [];
      return songs.slice().sort((a, b) => plays('song', b.id) - plays('song', a.id)).slice(0, limit);
    },
    async albums(q) {
      const lib = await d.library();
      let all = [...lib.albums.values()];
      if (q.genre) {
        const {albums} = lib.genres.get(simple(q.genre.name)) ?? {albums: new Set<string>()};
        all = all.filter((one) => albums.has(one.id));
      }
      if (q.favorite) all = all.filter((one) => one.favorite);
      if (q.sort === 'random') return {items: shuffled(all, q.limit), hasMore: false};
      if (q.sort === 'recent') all = all.filter((one) => lastAt(one) > 0);
      if (q.sort === 'frequent') all = all.filter((one) => plays('album', one.id) > 0);
      const by: Record<string, (a: ShelfAlbum, b: ShelfAlbum) => number> = {
        name: (a, b) => byName(a.name, b.name),
        artist: (a, b) => byName(a.artist, b.artist) || (a.year ?? 0) - (b.year ?? 0),
        newest: (a, b) => b.changed - a.changed,
        recent: (a, b) => lastAt(b) - lastAt(a),
        frequent: (a, b) => plays('album', b.id) - plays('album', a.id),
      };
      return page(all.sort(by[q.sort]), q.offset, q.limit);
    },
    async album(id) {
      const {songs, ...album} = need((await d.library()).albums.get(id), 'album');
      return {album, songs};
    },
    async songs(q) {
      const lib = await d.library();
      let all = q.genre ? (lib.genres.get(simple(q.genre.name))?.songs ?? []) : lib.songs;
      if (q.favorite) all = all.filter((one) => one.favorite);
      return q.random ? {items: shuffled(all, q.limit), hasMore: false} : page(all, q.offset, q.limit);
    },
    async genres() {
      const all = [...(await d.library()).genres.entries()].map(([id, {name}]) => ({id, name}));
      return all.sort((a, b) => byName(a.name, b.name));
    },
    playlists: async () => (await d.lists()).map(info),
    async playlist(id) {
      const list = await listAt(id);
      return {playlist: info(list), songs: list.songs};
    },
    async createPlaylist(name, songIds) {
      const id = `own-${crypto.randomUUID()}`;
      await d.saveList({id, name, songs: songIds});
      return info(await listAt(id));
    },
    async addToPlaylist(id, songIds) {
      const lib = await d.library();
      const list = await listAt(id);
      await save(list, [...list.songs, ...songIds.flatMap((one) => lib.byId.get(one) ?? [])]);
    },
    async findSongs(title, artist) {
      const lib = await d.library();
      const [name, who] = [simple(title), simple(artist)];
      const near = (a: string, b: string): boolean => a !== '' && b !== '' && (a.includes(b) || b.includes(a));
      return lib.songs.filter((s) => near(simple(s.title), name) && (who === '' || near(simple(s.artist), who))).slice(0, 50);
    },
    async removeFromPlaylist(id, song, at) {
      const {list, songs} = await taken(id, song, at);
      await save(list, songs);
    },
    async movePlaylistSong(id, song, at, to) {
      const {list, songs} = await taken(id, song, at);
      songs.splice(to, 0, list.songs[at]);
      await save(list, songs);
    },
    async renamePlaylist(id, name) {
      const list = await listAt(id);
      await save(list, list.songs, name);
    },
    async deletePlaylist(id) {
      const list = await listAt(id);
      if (!list.editable) await save(list, list.songs);
      await d.removeList(id);
    },
    async search(text, limit) {
      const lib = await d.library();
      const words = simple(text).split(/\s+/).filter((one) => one !== '');
      if (words.length === 0) return {artists: [], albums: [], songs: []};
      const fits = (name: string): boolean => words.every((one) => name.includes(one));
      /** Names that begin with what was typed come first. */
      const best = <T>(all: T[], name: (one: T) => string): T[] => {
        const starts = (one: T): number => (simple(name(one)).startsWith(words[0]) ? 0 : 1);
        return all.sort((a, b) => starts(a) - starts(b)).slice(0, limit);
      };
      const artists = [...lib.artists.values()].filter((one) => fits(simple(one.name)));
      const albums = [...lib.albums.values()].filter((one) => fits(simple(`${one.name} ${one.artist}`)));
      const songs = lib.songs.filter((one) => fits(lib.words.get(one.id) ?? ''));
      return {
        artists: best(artists, (one) => one.name),
        albums: best(albums, (one) => one.name),
        songs: best(songs, (one) => one.title),
      };
    },
    async setFavorite(kind, id, on) {
      await d.mark(`${kind}:${id}`, {favorite: on});
      const lib = await d.library();
      const one = kind === 'song' ? lib.byId.get(id) : kind === 'album' ? lib.albums.get(id) : lib.artists.get(id);
      if (one !== undefined) one.favorite = on;
    },
    /** Nobody here knows what sounds alike, so the genre has to do; the player listens to them itself. */
    async similar(song, limit) {
      if (song.genre === undefined) return [];
      const all = (await d.library()).genres.get(simple(song.genre))?.songs ?? [];
      return shuffled(all.filter((one) => one.id !== song.id), limit);
    },
    lyrics: async () => [],
    stream: (song) => ({url: LOCAL_SONG + song.id, codec: song.codec, container: song.container, converted: false}),
    artUrl: (artId) => `saved-art:${LOCAL.id}/${artId}`,
    fanArt: async () => [],
    portrait: async () => undefined,
    async report({song, type, playedMs}) {
      // Half a song, or four minutes, is listening to it.
      if (type !== 'stop' || playedMs < Math.min(240_000, Math.max(20_000, song.durationMs / 2))) return;
      const ids = [`song:${song.id}`, ...(song.albumId === undefined ? [] : [`album:${song.albumId}`])];
      for (const id of ids) await d.mark(id, {plays: (d.marks.get(id)?.plays ?? 0) + 1, lastAt: Date.now()});
    },
    signOut: async () => undefined,
  };
}
