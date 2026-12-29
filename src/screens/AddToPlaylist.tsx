import {useRef, useState, type JSX} from 'react';
import {useApp, useServer} from '../app/context';
import {playlistsChanged} from '../app/playlists';
import {useStore} from '../store/useStore';
import {NewPlaylist} from './NewPlaylist';
import {Await, countSongs} from './parts';
import {errorWords, useLoad} from './useLoad';
import {useMenuFocus} from './useMenuFocus';

/** Puts songs in a playlist, or in a new one. */
export function AddToPlaylistDialog(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const {menuSongs: songs} = useStore(app.view);
  const lists = useLoad(() => server.playlists(), [server]);
  const [problem, setProblem] = useState('');
  const busy = useRef(false);
  const dialog = useMenuFocus<HTMLDivElement>();
  const ids = songs.map((song) => song.id);
  const what = songs.length === 1 ? songs[0].title : countSongs(songs.length);
  const close = (): void => app.view.set({menu: null, menuSongs: []});
  const done = (name: string): void => {
    close();
    app.liked(songs);
    playlistsChanged(app);
    app.notify(`${what} ${songs.length === 1 ? 'was' : 'were'} added to ${name}.`);
  };
  const add = async (id: string, name: string): Promise<void> => {
    // A double-click must not add everything twice.
    if (busy.current) return;
    busy.current = true;
    try {
      await server.addToPlaylist(id, ids);
      done(name);
    } catch (error) {
      setProblem(errorWords(error));
    }
    busy.current = false;
  };
  return (
    <>
      <div className="behind-menu" onClick={close} />
      <div className="menu visual-menu" role="dialog" aria-label="Add to a playlist" ref={dialog}>
        <h2>{`Add ${what} to a playlist`}</h2>
        {problem !== '' && <p role="alert">{problem}</p>}
        <NewPlaylist songIds={ids} made={(list) => done(list.name)} />
        <Await from={lists}>
          {(all) => (
            <div className="choices">
              {all
                .filter((one) => one.editable)
                .map((one) => (
                  <button key={one.id} type="button" onClick={() => void add(one.id, one.name)}>
                    {one.name}
                  </button>
                ))}
            </div>
          )}
        </Await>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}
