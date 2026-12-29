import type {JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {showState} from '../app/control';
import {openShow} from '../app/openShow';
import {runCommand, type Hands} from '../app/run';
import {VISUALS} from '../contracts';
import {plainWords} from '../servers/words';
import {useStore} from '../store/useStore';
import {Visual} from '../visuals/Visual';
import {AutoDj} from './AutoDj';
import {LIGHTS} from './Menus';
import {MixNow} from './DjPerform';
import {SeekBar, SongButtons, Volume} from './Transport';

const NO_HANDS: Hands = {choose: () => undefined, move: () => undefined, fullscreen: () => undefined};

/** What must stay in reach the whole night: the wall, the song and the show window. */
export function DjDeck(): JSX.Element {
  return (
    <div className="deck">
      <Wall />
      <Now />
      <Show />
    </div>
  );
}

function Wall(): JSX.Element {
  const app = useApp();
  // Drawn again when the song or its pictures change.
  usePlayer();
  useStore(app.pictures);
  useStore(app.view);
  const {visual, light} = useStore(app.settings);
  return (
    <section className="wall-box">
      <div className="preview" aria-hidden="true">
        <Visual state={showState(app)} />
      </div>
      <div className="wall-tools">
        <p className="visual-name">{VISUALS.find((one) => one.id === visual)?.name}</p>
        <div className="actions">
          <button type="button" aria-label="Previous visual" title="Previous visual" onClick={() => runCommand(app, {name: 'visualPrev'}, NO_HANDS)}>
            ‹
          </button>
          <button type="button" aria-label="Next visual" title="Next visual" onClick={() => runCommand(app, {name: 'visualNext'}, NO_HANDS)}>
            ›
          </button>
        </div>
        <div className="actions" role="group" aria-label="Room light">
          {LIGHTS.map((one) => (
            <button
              key={one.id}
              type="button"
              aria-pressed={one.id === light}
              onClick={() => app.settings.set({light: one.id})}
            >
              {one.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function Now(): JSX.Element {
  const {djLevel} = useStore(useApp().settings);
  const {queue, index, repeat, message} = usePlayer();
  const now = queue[index]?.song;
  const next = (queue[index + 1] ?? (repeat === 'all' ? queue[0] : undefined))?.song;
  return (
    <section className="now-box">
      <div>
        <p className="now-title">{now === undefined ? 'Nothing is playing.' : `Now: ${now.title}`}</p>
        <p className="detail">{next === undefined ? 'Nothing is next.' : `Next: ${next.title}`}</p>
      </div>
      {message !== '' && <p role="status">{plainWords(message)}</p>}
      <SeekBar />
      <div className="now-tools">
        <SongButtons />
        <MixNow />
        {djLevel === 'simple' && <AutoDj />}
        <Volume />
      </div>
    </section>
  );
}

function Show(): JSX.Element {
  const app = useApp();
  const {black, showOpen} = useStore(app.view);
  return (
    <section>
      <button type="button" className="blackout" aria-pressed={black} onClick={() => app.view.set({black: !black})}>
        Blackout
      </button>
      <div className="actions">
        <button type="button" onClick={() => void openShow(window, app.notify)}>
          Open the show window
        </button>
        <button type="button" onClick={() => app.go({name: 'player'})}>
          Open player
        </button>
      </div>
      <p className="detail">{showOpen ? 'The show window is open.' : 'Open it on the projector, then press F to fill the screen.'}</p>
    </section>
  );
}
