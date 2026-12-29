import {useRef, useState, type JSX} from 'react';
import type {Match} from '@tv/import/match';
import type {WantedList} from '@tv/import/read';
import {useServer} from '../app/context';
import {chosenSongs, haveWords} from '../app/importList';
import {countSongs} from './parts';
import {errorWords} from './useLoad';

interface Props {
  list: WantedList;
  matches: Match[];
  again(): void;
  saved(id: string, name: string): void;
  cancel(): void;
}

/** What the library has of the playlist: doubtful songs can be left out before it is saved. */
export function ImportCheck(p: Props): JSX.Element {
  const server = useServer();
  const {matches} = p;
  const [name, setName] = useState(p.list.name);
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const songs = chosenSongs(matches, left);
  const doubtful = matches.flatMap((m, i) => (m.verdict === 'check' ? [{...m, i}] : []));
  const missing = matches.filter((m) => m.verdict === 'missing');
  const unknown = matches.filter((m) => m.verdict === 'unknown').length;

  const flip = (i: number): void => {
    const next = new Set(left);
    if (!next.delete(i)) next.add(i);
    setLeft(next);
  };
  const save = async (): Promise<void> => {
    if (busy.current || name.trim() === '') return;
    busy.current = true;
    setSaving(true);
    try {
      const made = await server.createPlaylist(name.trim(), songs.map((song) => song.id));
      p.saved(made.id, name.trim());
    } catch (error) {
      setProblem(errorWords(error));
      setSaving(false);
    }
    busy.current = false;
  };

  return (
    <>
      <h2>{haveWords(songs.length, matches.length)}</h2>
      {unknown > 0 && (
        <div className="actions">
          <p>Your music server did not answer about {countSongs(unknown)}.</p>
          <button type="button" onClick={p.again}>
            Look again
          </button>
        </div>
      )}
      <form
        className="actions"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {songs.length > 0 && (
          <>
            <input aria-label="Playlist name" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" disabled={saving || name.trim() === ''}>
              Save playlist
            </button>
          </>
        )}
        <button type="button" onClick={p.cancel}>
          Cancel
        </button>
      </form>
      {problem !== '' && <p role="alert">{problem}</p>}
      {doubtful.length > 0 && (
        <section>
          <h2>Are these right?</h2>
          <p className="detail">Untick the ones you do not want.</p>
          <ul className="doubtful">
            {doubtful.map(({i, wanted, song, why}) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={!left.has(i)} onChange={() => flip(i)} />
                  <span>
                    <strong>{`${wanted.title} · ${wanted.artist}`}</strong>
                    <span className="detail">{`Yours: ${song?.title} · ${song?.artist} · ${song?.album}`}</span>
                    <span className="detail">{why}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}
      {missing.length > 0 && (
        <section>
          <h2>Not in your library</h2>
          <ul className="missing">
            {missing.map(({wanted}, i) => (
              <li key={i}>
                <span>{wanted.title}</span> <span className="detail">{wanted.artist}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
