import {useState, type JSX} from 'react';
import {useApp} from '../app/context';
import type {LocalMusic, LocalState} from '../local/localMusic';
import {canRemember, pickFolder} from '../local/pick';
import {createStore} from '../store/store';
import {useStore} from '../store/useStore';

const NONE = createStore<LocalState>({folders: [], scanning: null, report: '', songs: 0});

/** Lets the person choose a folder and starts reading it. */
export function useFolderPicker(): {problem: string; choose(id?: string): Promise<boolean>} {
  const {local} = useApp();
  const [problem, setProblem] = useState('');
  return {
    problem,
    async choose(id) {
      setProblem('');
      try {
        const picked = await pickFolder();
        if (picked === null || local === null) return false;
        const wrong = await local.add(picked, id);
        setProblem(wrong);
        return wrong === '';
      } catch {
        setProblem('That folder could not be opened.');
        return false;
      }
    },
  };
}

function Progress(p: {state: LocalState}): JSX.Element | null {
  const {scanning, report} = p.state;
  if (scanning !== null) {
    return <p role="status">{`Reading ${scanning.name}: ${scanning.seen.toLocaleString('en')} songs so far. You can already play music.`}</p>;
  }
  return report === '' ? null : <p className="detail">{report}</p>;
}

/** On every page: folders the browser locked, or no music yet. */
export function FolderBanner(): JSX.Element | null {
  const {local} = useApp();
  const state = useStore(local?.state ?? NONE);
  const {problem, choose} = useFolderPicker();
  if (local === null) return null;
  const locked = state.folders.filter((one) => !one.ready);
  if (state.folders.length === 0) {
    return (
      <div className="banner">
        <p>Choose the folder with your music. It stays where it is, and nothing in it is changed.</p>
        <button type="button" onClick={() => void choose()}>
          Choose a music folder
        </button>
        {problem !== '' && <p role="alert">{problem}</p>}
      </div>
    );
  }
  if (locked.length === 0) {
    return state.scanning !== null && state.songs < 1000 ? <div className="banner"><Progress state={state} /></div> : null;
  }
  const [first] = locked;
  return (
    <div className="banner">
      {first.remembered ? (
        <>
          <p>Your browser asks again before Astra Afterglow may open your music folder.</p>
          <button type="button" onClick={() => void local.allow()}>
            Open my music
          </button>
        </>
      ) : (
        <>
          <p>{`This browser forgets music folders when it closes. Choose ${first.name} again to play its songs.`}</p>
          <button type="button" onClick={() => void choose(first.id)}>
            {`Choose ${first.name}`}
          </button>
        </>
      )}
      {problem !== '' && <p role="alert">{problem}</p>}
    </div>
  );
}

/** The part of Settings about music folders. */
export function MusicFolders(p: {local: LocalMusic}): JSX.Element {
  const state = useStore(p.local.state);
  const {problem, choose} = useFolderPicker();
  const busy = state.scanning !== null;
  return (
    <section>
      <h2>Music folders</h2>
      <p className="detail">
        Astra Afterglow only reads these folders. Your files are never changed or copied.
        {!canRemember() && ' This browser forgets them when it closes, so you choose them again each time.'}
      </p>
      <ul className="saved">
        {state.folders.map((one) => (
          <li key={one.id}>
            <span className="name">{one.name}</span>
            <span className="detail">{one.ready ? '' : 'Locked by the browser'}</span>
            <div className="actions">
              {!one.ready && (
                <button type="button" onClick={() => void (one.remembered ? p.local.allow() : choose(one.id))}>
                  {`Open ${one.name}`}
                </button>
              )}
              <button type="button" onClick={() => void p.local.remove(one.id)}>
                {`Remove ${one.name}`}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <Progress state={state} />
      {problem !== '' && <p role="alert">{problem}</p>}
      <div className="actions">
        <button type="button" onClick={() => void choose()}>
          Add a folder
        </button>
        {canRemember() && state.folders.length > 0 && (
          <button type="button" disabled={busy} onClick={() => void p.local.rescan()}>
            Look for new songs
          </button>
        )}
      </div>
    </section>
  );
}
