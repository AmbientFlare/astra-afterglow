import type {MusicServer} from '../shared';

type SavedLookup = {song(id: string): boolean; art(id: string): boolean};

/**
 * The same server, except a saved song streams from `saved:<serverId>/<songId>`
 * and a saved cover from `saved-art:<serverId>/<artId>`. Everything else passes
 * through to the original server, with the original `this`.
 */
export function withSaved(server: MusicServer, saved: SavedLookup): MusicServer {
  const serverId = server.profile.id;
  const key = (id: string): string => `${serverId}/${id}`;
  return {
    profile: server.profile,
    artists: (...args) => server.artists(...args),
    artist: (...args) => server.artist(...args),
    topSongs: (...args) => server.topSongs(...args),
    albums: (...args) => server.albums(...args),
    album: (...args) => server.album(...args),
    songs: (...args) => server.songs(...args),
    genres: (...args) => server.genres(...args),
    playlists: (...args) => server.playlists(...args),
    playlist: (...args) => server.playlist(...args),
    createPlaylist: (...args) => server.createPlaylist(...args),
    addToPlaylist: (...args) => server.addToPlaylist(...args),
    findSongs: (...args) => server.findSongs(...args),
    removeFromPlaylist: (...args) => server.removeFromPlaylist(...args),
    movePlaylistSong: (...args) => server.movePlaylistSong(...args),
    // Stays missing when the server cannot rename, so screens can tell.
    renamePlaylist: server.renamePlaylist && ((id, name) => server.renamePlaylist!(id, name)),
    canSetGenre: server.canSetGenre && (() => server.canSetGenre!()),
    setGenre: server.setGenre && ((id, genre) => server.setGenre!(id, genre)),
    deletePlaylist: (...args) => server.deletePlaylist(...args),
    search: (...args) => server.search(...args),
    setFavorite: (...args) => server.setFavorite(...args),
    similar: (...args) => server.similar(...args),
    lyrics: (...args) => server.lyrics(...args),
    fanArt: (...args) => server.fanArt(...args),
    portrait: (...args) => server.portrait(...args),
    report: (...args) => server.report(...args),
    signOut: (...args) => server.signOut(...args),
    stream(song, direct) {
      const source = server.stream(song, direct);
      return saved.song(key(song.id)) ? {...source, url: `saved:${key(song.id)}`} : source;
    },
    artUrl(artId, size) {
      return saved.art(key(artId)) ? `saved-art:${key(artId)}` : server.artUrl(artId, size);
    },
  };
}