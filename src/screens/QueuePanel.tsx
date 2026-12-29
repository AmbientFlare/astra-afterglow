import {useEffect, useRef, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {askPlaylist, queueSongs} from '../app/playlists';
import {QueueList} from './QueueList';

export function QueuePanel(): JSX.Element {
  const app = useApp();
  const {queue} = usePlayer();
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const playing = panel.current?.querySelector<HTMLElement>('li[aria-current] .name');
    (playing ?? close.current)?.focus();
  }, []);
  return (
    <section className="queue" aria-label="Queue" ref={panel}>
      <header>
        <h2>Queue</h2>
        <button type="button" ref={close} onClick={() => app.view.set({menu: null})}>
          Close
        </button>
      </header>
      {queue.length > 0 && (
        <button type="button" onClick={() => askPlaylist(app, queueSongs(app))}>
          Save as a playlist
        </button>
      )}
      <QueueList />
    </section>
  );
}
