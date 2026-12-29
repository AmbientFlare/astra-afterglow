import {useEffect, useRef, useState, type JSX} from 'react';
import {matchAll, type Match} from '@tv/import/match';
import type {WantedList} from '@tv/import/read';
import {useApp, useServer} from '../../app/context';
import {readFiles} from '../../app/importList';
import {playlistsChanged} from '../../app/playlists';
import {ImportCheck} from '../ImportCheck';
import {countSongs} from '../parts';

type Step =
  | {name: 'pick'}
  | {name: 'looking'; list: WantedList; done: number}
  | {name: 'found'; list: WantedList; matches: Match[]};

/** Makes a playlist from a file another music app saved, with the songs the library has. */
export function ImportPlaylistPage(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const [step, setStep] = useState<Step>({name: 'pick'});
  /** Read from files and not saved yet. */
  const [lists, setLists] = useState<WantedList[]>([]);
  const [problem, setProblem] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  /** Each look has its own number, so an old one stops when another starts. */
  const round = useRef(0);
  useEffect(
    () => () => {
      round.current += 1;
    },
    [],
  );

  const look = async (list: WantedList, before?: Match[]): Promise<void> => {
    const mine = ++round.current;
    const old = (): boolean => round.current !== mine;
    // A second look is only for what the server did not answer about.
    const places = list.songs.flatMap((_, i) => (before === undefined || before[i].verdict === 'unknown' ? [i] : []));
    setStep({name: 'looking', list, done: 0});
    const wanted = places.map((i) => list.songs[i]);
    const found = await matchAll(server, wanted, (done) => old() || setStep({name: 'looking', list, done: done / places.length}), old);
    if (old()) return;
    const matches = [...(before ?? [])];
    places.forEach((place, n) => {
      matches[place] = found[n];
    });
    setStep({name: 'found', list, matches});
  };
  const add = async (files: File[]): Promise<void> => {
    if (files.length === 0) return;
    const read = await readFiles(files);
    setProblem(read.empty.length === 0 ? '' : `No playlist found in ${read.empty.join(', ')}. If it is a zip, unpack it first.`);
    if (read.lists.length === 0) return;
    setLists([...lists, ...read.lists]);
    if (lists.length + read.lists.length === 1) void look(read.lists[0]);
  };
  const leave = (list: WantedList): void => {
    setLists(lists.filter((one) => one !== list));
    setStep({name: 'pick'});
  };
  const saved = (list: WantedList, id: string, name: string): void => {
    playlistsChanged(app);
    if (lists.length > 1) {
      app.notify(`Saved ${name}.`);
      leave(list);
      return;
    }
    // Back should not lead to an import that is done.
    app.back();
    app.go({name: 'playlist', id});
  };

  return (
    <div className="import">
      <h1>{step.name === 'pick' ? 'Import a playlist' : step.list.name}</h1>
      {step.name === 'pick' && (
        <>
          <p className="detail">
            Bring a playlist over from Spotify, Apple Music or another app. First save it as a file. Exportify does that
            for Spotify, and TuneMyMusic or Soundiiz for most others. Then choose the file here.
          </p>
          <p className="detail">It uses the songs you already have on your music server. It does not download music.</p>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept=".csv,.tsv,.txt,.json,.xml,.m3u,.m3u8"
            aria-label="Playlist files"
            onChange={(e) => {
              void add([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <button type="button" className="main" onClick={() => picker.current?.click()}>
            Choose a file
          </button>
          {problem !== '' && <p role="alert">{problem}</p>}
          {lists.length > 0 && (
            <section>
              <h2>Which playlist?</h2>
              <ul className="files stacked">
                {lists.map((list, i) => (
                  <li key={i}>
                    <button type="button" className="file-name" onClick={() => void look(list)}>
                      {list.name}
                    </button>
                    <span className="detail">{countSongs(list.songs.length)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {step.name === 'looking' && (
        <>
          <p role="status">
            Looking for {countSongs(step.list.songs.length)} in your library. {Math.floor(step.done * 100)}%
          </p>
          <button
            type="button"
            onClick={() => {
              round.current += 1;
              leave(step.list);
            }}
          >
            Stop
          </button>
        </>
      )}
      {step.name === 'found' && (
        <ImportCheck
          list={step.list}
          matches={step.matches}
          again={() => void look(step.list, step.matches)}
          saved={(id, name) => saved(step.list, id, name)}
          cancel={() => leave(step.list)}
        />
      )}
    </div>
  );
}
