import type {FoundServer, MusicServer, ServerProfile, Song} from '../src/shared';

export const song = (n: number, more: Partial<Song> = {}): Song => ({
  id: `s${n}`, title: `Song ${n}`, artist: 'The Testers', artistId: 'ar1', album: 'First Album', albumId: 'al1',
  track: n, durationMs: 200_000, codec: 'mp3', container: 'mp3', artId: 'art1', ...more,
});
export const songs = [song(1), song(2), song(3)];
export const profile: ServerProfile = {
  id: 'srv1', kind: 'subsonic', product: 'Navidrome', baseUrl: 'http://music.test', userName: 'sam',
  deviceId: 'd1', secret: {type: 'saltToken', salt: 'x', token: 'y'}, extensions: [],
};
const album = {id: 'al1', name: 'First Album', artist: 'The Testers', artistId: 'ar1', artId: 'art1', year: 2020};
const artist = {id: 'ar1', name: 'The Testers', albumCount: 1};
const playlist = {id: 'pl1', name: 'Party', songCount: 3, editable: true};
export const fakeServer = (more: Partial<MusicServer> = {}): MusicServer => ({
  profile,
  artists: async () => ({items: [artist], hasMore: false}),
  artist: async () => ({artist, albums: [album]}),
  topSongs: async () => songs,
  albums: async () => ({items: [album], hasMore: false}),
  album: async () => ({album, songs}),
  songs: async () => ({items: songs, hasMore: false}),
  genres: async () => [{id: 'g1', name: 'Rock'}],
  playlists: async () => [playlist],
  playlist: async () => ({playlist, songs}),
  createPlaylist: async () => playlist,
  addToPlaylist: async () => undefined,
  findSongs: async () => [],
  removeFromPlaylist: async () => undefined,
  movePlaylistSong: async () => undefined,
  deletePlaylist: async () => undefined,
  search: async () => ({artists: [artist], albums: [album], songs}),
  setFavorite: async () => undefined,
  similar: async () => [],
  lyrics: async () => [{atMs: 0, text: 'First line'}, {atMs: 5000, text: 'Second line'}],
  stream: (s) => ({url: `http://music.test/${s.id}`, codec: s.codec, container: s.container, converted: false}),
  artUrl: (id, size) => `http://music.test/art/${id}/${size}`,
  fanArt: async () => [],
  portrait: async () => undefined,
  report: async () => undefined,
  signOut: async () => undefined,
  ...more,
});
export const found: FoundServer = {
  kind: 'subsonic', product: 'Navidrome', baseUrl: 'http://music.test', signIn: ['password'], insecure: false,
};
export const fakeKv = (start: Record<string, string> = {}) => {
  const m = new Map(Object.entries(start));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};
