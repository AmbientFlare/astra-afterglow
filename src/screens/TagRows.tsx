import {useEffect, useId, useRef, useState, type JSX} from 'react';
import {useServer} from '../app/context';
import type {Look, Untagged} from '../app/genreGuess';
import {genreTable, saveGenres} from '../app/genreSave';
import {countSongs} from './parts';

const AT_ONCE = 50;

function download(text: string): void {
  const url = URL.createObjectURL(new Blob([text], {type: 'text/csv'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Genres for my music.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The albums with their guesses: tick, change or fill in, then save. */
export function TagRows(p: {look: Look; mayEdit: boolean}): JSX.Element {
  const server = useServer();
  const names = useId();
  const [rows, setRows] = useState(() => [...p.look.albums].sort((a, b) => Number(a.genre === '') - Number(b.genre === '')));
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(p.look.albums.filter((row) => row.genre !== '' && !row.unsure).map((row) => row.key)),
  );
  const [shown, setShown] = useState(AT_ONCE);
  const [saving, setSaving] = useState<string | null>(null);
  const [result, setResult] = useState('');
  const go = useRef(true);
  useEffect(() => {
    go.current = true;
    return () => void (go.current = false);
  }, []);

  const tick = (key: string, on: boolean): void => {
    const next = new Set(ticked);
    if (on) next.add(key);
    else next.delete(key);
    setTicked(next);
  };
  const fill = (row: Untagged, genre: string): void => {
    setRows(rows.map((r) => (r === row ? {...r, genre} : r)));
    tick(row.key, genre.trim() !== '');
  };
  const chosen = rows.filter((row) => ticked.has(row.key) && row.genre.trim() !== '').map((row) => ({...row, genre: row.genre.trim()}));
  const left = rows.reduce((sum, row) => sum + row.songs.length, 0);
  const count = chosen.reduce((sum, row) => sum + row.songs.length, 0);

  const save = async (): Promise<void> => {
    go.current = true;
    setResult('');
    setSaving(`Saving 0 of ${count}`);
    const {done, failed} = await saveGenres(server, chosen, (n) => setSaving(`Saving ${n} of ${count}`), () => go.current);
    setRows((now) => now.flatMap((row) => {
      const songs = row.songs.filter((song) => !done.has(song.id));
      return songs.length === 0 ? [] : [{...row, songs}];
    }));
    setSaving(null);
    setResult(
      `${countSongs(done.size)} saved.${done.size > 0 ? ' A new genre can take until the next library scan to show up under Genres.' : ''}${failed > 0 ? ` Your music server did not take ${countSongs(failed)}. You can try those again.` : ''}`,
    );
  };

  return (
    <>
      <h2>{left === 0 ? 'Every song has a genre' : `${countSongs(left)} with no genre`}</h2>
      {!p.mayEdit && (
        <p>
          {server.setGenre === undefined
            ? `${server.profile.product} only reads genres from the music files, so Astra Afterglow cannot change them there. You can save this list and use it with a tagging program.`
            : 'Your login may not change songs on this server. You can save this list for the person who runs it.'}
        </p>
      )}
      <div className="actions">
        {saving !== null ? (
          <>
            <p role="status">{saving}</p>
            <button type="button" onClick={() => void (go.current = false)}>
              Stop
            </button>
          </>
        ) : left > 0 && (
          <button
            type="button"
            disabled={count === 0}
            onClick={() => (p.mayEdit ? void save() : download(genreTable(chosen)))}
          >
            {p.mayEdit ? `Save genres for ${countSongs(count)}` : `Save a list of ${countSongs(count)}`}
          </button>
        )}
      </div>
      {result !== '' && <p role="status">{result}</p>}
      <datalist id={names}>
        {p.look.genres.slice(0, 200).map((genre) => (
          <option key={genre} value={genre} />
        ))}
      </datalist>
      <ul className="doubtful tags">
        {rows.slice(0, shown).map((row) => (
          <li key={row.key}>
            <label>
              <input
                type="checkbox"
                disabled={saving !== null || row.genre.trim() === ''}
                checked={ticked.has(row.key)}
                onChange={(e) => tick(row.key, e.target.checked)}
              />
              <span>
                <strong>{`${row.album || 'No album'} · ${row.artist}`}</strong>
                <span className="detail">{`${countSongs(row.songs.length)} · ${row.why || 'No good guess'}`}</span>
              </span>
            </label>
            <input
              aria-label={`Genre for ${row.album || row.artist}`}
              placeholder="Genre"
              list={names}
              disabled={saving !== null}
              value={row.genre}
              onChange={(e) => fill(row, e.target.value)}
            />
          </li>
        ))}
      </ul>
      {rows.length > shown && (
        <button type="button" onClick={() => setShown(shown + AT_ONCE)}>
          Show more
        </button>
      )}
    </>
  );
}
