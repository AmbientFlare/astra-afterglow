import type {Song} from '../shared';
import type {App} from './app';

/** Lists of playlists on screen load again. */
export function playlistsChanged(app: App): void {
  app.view.set({playlistsAt: app.view.get().playlistsAt + 1});
}

/** Opens the dialog that puts these songs in a playlist. */
export function askPlaylist(app: App, songs: Song[]): void {
  app.view.set({menu: 'addToPlaylist', menuSongs: songs});
}

export function queueSongs(app: App): Song[] {
  return app.player.getState().queue.map((entry) => entry.song);
}
