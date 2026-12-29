import {useEffect, useState, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {showState} from '../app/control';
import {plainWords} from '../servers/words';
import {useStore} from '../store/useStore';
import {Visual} from '../visuals/Visual';
import {Lyrics} from './Lyrics';
import {Cover} from './parts';
import {isOn, SeekBar, SongButtons, Volume} from './Transport';

export const HIDE_MS = 6000;

/** True for a while after the mouse moves, and always while `stay`. Of the keys only Tab counts: the others work unseen. */
function useAwake(stay: boolean): boolean {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wake = (): void => {
      setAwake(true);
      clearTimeout(timer);
      if (!stay) timer = setTimeout(() => setAwake(false), HIDE_MS);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') wake();
    };
    wake();
    const signs = ['mousemove', 'pointerdown', 'wheel'] as const;
    window.addEventListener('keydown', onKey);
    for (const sign of signs) window.addEventListener(sign, wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      for (const sign of signs) window.removeEventListener(sign, wake);
    };
  }, [stay]);
  return awake || stay;
}

export function PlayerPage(): JSX.Element {
  const app = useApp();
  const {queue, index, phase, message} = usePlayer();
  const {menu, black} = useStore(app.view);
  useStore(app.settings);
  useStore(app.pictures);
  const awake = useAwake(menu !== null || !isOn(phase));
  /** The cover, the names and the lyrics never cover the visual unless asked for. */
  const [words, setWords] = useState(false);
  const song = queue[index]?.song;
  return (
    <div className={`player${awake ? '' : ' asleep'}${words ? ' words' : ''}`}>
      <div className="visual">
        <Visual state={showState(app)} />
      </div>
      <div className="controls">
        <header>
          <button type="button" onClick={() => app.back()}>
            Back
          </button>
        </header>
        {song === undefined ? (
          <p className="empty">Nothing is playing.</p>
        ) : (
          <>
            <div className="song">
              <Cover artId={song.artId} size={800} name={song.album} />
              <div>
                <h1>{song.title}</h1>
                <p className="detail">{song.artist}</p>
              </div>
            </div>
            <Lyrics key={song.id} song={song} open={words} />
          </>
        )}
        <div className="bottom">
          {message !== '' && <p role="status">{plainWords(message)}</p>}
          <SeekBar />
          <div className="line">
            <div className="actions">
              <button type="button" aria-pressed={menu === 'queue'} onClick={() => app.view.set({menu: 'queue'})}>
                Queue
              </button>
              <button type="button" aria-pressed={words} onClick={() => setWords(!words)}>
                Lyrics
              </button>
              <button type="button" onClick={() => app.view.set({menu: 'visual'})}>
                Visual
              </button>
              <button type="button" onClick={() => app.view.set({menu: 'song', menuSong: null})}>
                Song
              </button>
            </div>
            <SongButtons />
            <div className="actions">
              <Volume />
              <button type="button" aria-pressed={black} onClick={() => app.view.set({black: !black})}>
                Blackout
              </button>
              <button type="button" onClick={toggleFullScreen}>
                Full screen
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function toggleFullScreen(): void {
  const change =
    document.fullscreenElement === null
      ? document.documentElement.requestFullscreen?.()
      : document.exitFullscreen?.();
  // A refusal is the browser's business.
  change?.catch(() => undefined);
}
