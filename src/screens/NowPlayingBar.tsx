import type {JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {plainWords} from '../servers/words';
import {useStore} from '../store/useStore';
import {NewToYou} from './NewToYou';
import {Cover} from './parts';
import {SeekBar, SongButtons, Volume} from './Transport';

/** Along the bottom while anything is queued. */
export function NowPlayingBar(): JSX.Element | null {
  const app = useApp();
  const {queue, index, message} = usePlayer();
  const {menu} = useStore(app.view);
  const song = queue[index]?.song;
  if (song === undefined) {
    return null;
  }
  return (
    <footer className="bar">
      <button
        type="button"
        className="now"
        aria-label={`Open player: ${song.title}`}
        onClick={() => app.go({name: 'player'})}
      >
        <Cover artId={song.artId} size={200} name={song.album} />
        <span className="name">{song.title}</span>
        <span className="detail">{song.artist}</span>
      </button>
      <div className="middle">
        <SongButtons />
        <SeekBar />
        <NewToYou song={song} />
        {message !== '' && <p role="status">{plainWords(message)}</p>}
      </div>
      <div className="right">
        <button
          type="button"
          aria-pressed={menu === 'queue'}
          onClick={() => app.view.set({menu: menu === 'queue' ? null : 'queue'})}
        >
          Queue
        </button>
        <Volume />
      </div>
    </footer>
  );
}
