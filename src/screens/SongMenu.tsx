import type {JSX} from 'react';
import {useApp, usePlayer, useServer} from '../app/context';
import {addToQueue} from '../app/playing';
import {askPlaylist} from '../app/playlists';
import type {Song} from '../shared';
import {useStore} from '../store/useStore';
import {errorWords} from './useLoad';
import {useMenuFocus} from './useMenuFocus';

/** Changes made here, since the song in hand still says what the server said before. */
const changed = new WeakMap<Song, boolean>();

export function SongMenu(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const {menuSong, menuPlay} = useStore(app.view);
  const {queue, index} = usePlayer();
  const song = menuSong ?? queue[index]?.song;
  const menu = useMenuFocus<HTMLDivElement>();

  const close = (): void => app.view.set({menu: null, menuSong: null, menuPlay: null});
  const item = (name: string, act: () => void): JSX.Element => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        close();
        act();
      }}
    >
      {name}
    </button>
  );

  const favorite = async (one: Song, on: boolean): Promise<void> => {
    try {
      await server.setFavorite('song', one.id, on);
      changed.set(one, on);
      app.notify(on ? 'Added to favorites.' : 'Removed from favorites.');
    } catch (error) {
      app.notify(errorWords(error));
    }
  };

  const {albumId, artistId} = song ?? {};
  const isFavorite = song !== undefined && (changed.get(song) ?? song.favorite ?? false);
  return (
    <>
      <div className="behind-menu" onClick={close} />
      <div className="menu" role="menu" aria-label="Song options" ref={menu}>
        <p>{song === undefined ? 'Nothing is playing.' : song.title}</p>
        {song !== undefined && (
          <>
            {item('Add to queue', () => addToQueue(app, [song], song.title))}
            {item('Play next', () => app.player.playNext([song]))}
            {menuSong !== null && menuPlay !== null && item('Play now', menuPlay)}
            {item('Add to playlist', () => askPlaylist(app, [song]))}
            {item('Choose its pictures', () => app.view.set({menu: 'songPictures', menuSong: song}))}
            {albumId !== undefined && item('Go to album', () => app.go({name: 'album', id: albumId}))}
            {artistId !== undefined && item('Go to artist', () => app.go({name: 'artist', id: artistId}))}
            {item(isFavorite ? 'Remove favorite' : 'Favorite', () => void favorite(song, !isFavorite))}
          </>
        )}
        {item('Close', () => undefined)}
      </div>
    </>
  );
}
