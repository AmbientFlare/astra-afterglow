import {useEffect, useRef, useState, type JSX} from 'react';
import {useApp, useServer} from '../../app/context';
import {allSongs, guessFromLibrary, guessFromSimilar, type Look} from '../../app/genreGuess';
import {TagRows} from '../TagRows';
import {errorWords} from '../useLoad';

/** Finds the songs with no genre and offers one. Nothing changes until the person saves it. */
export function TagsPage(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [look, setLook] = useState<Look | null>(null);
  const [mayEdit, setMayEdit] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  const start = async (): Promise<void> => {
    const go = (): boolean => here.current;
    setProblem('');
    setLook(null);
    setBusy('Looking through your songs');
    try {
      const songs = await allSongs(server, (n) => setBusy(`Looking through your songs: ${n.toLocaleString()} so far`), go);
      const found = guessFromLibrary(songs);
      const albums = await guessFromSimilar(
        app,
        songs,
        found.albums,
        (left) => setBusy(`Working out genres: ${left} ${left === 1 ? 'artist' : 'artists'} to go`),
        go,
      );
      const may = albums.length > 0 && server.setGenre !== undefined && (await server.canSetGenre?.().catch(() => false));
      if (!go()) return;
      setMayEdit(may === true);
      setLook({...found, albums});
    } catch (error) {
      if (go()) setProblem(errorWords(error));
    }
    if (go()) setBusy('');
  };

  return (
    <div className="import">
      <h1>Songs with no genre</h1>
      {look === null && busy === '' && (
        <>
          <p>
            Astra Afterglow looks for songs without a genre and works out what fits, going by the rest of your library. You
            check the list first. Nothing changes until you save it.
          </p>
          <button type="button" onClick={() => void start()}>
            Look for songs
          </button>
        </>
      )}
      {busy !== '' && <p role="status">{busy}</p>}
      {problem !== '' && <p role="alert">{problem}</p>}
      {look !== null && (
        <>
          {look.albums.length === 0 ? <h2>Every song has a genre</h2> : <TagRows look={look} mayEdit={mayEdit} />}
          <button type="button" onClick={() => void start()}>
            Look again
          </button>
        </>
      )}
    </div>
  );
}
