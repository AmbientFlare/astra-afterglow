import {useEffect, useRef, useState, type JSX, type ReactNode} from 'react';
import {useApp} from '../app/context';
import type {Song} from '../shared';
import {Empty} from './parts';
import {useSongSearch} from './useSongSearch';

const TEXT_BOX = 'input:not([type="range"], [type="checkbox"]), textarea, select';

/** Finds songs in the whole library while typing. Enter takes the first one, and the next word starts a new search. */
export function SongFinder(p: {
  label: string;
  limit: number;
  /** What Enter does, for the hint: "add it to the queue". */
  enter: string;
  pick(song: Song): void;
  /** Letters typed anywhere on the page go into the box. */
  typeAnywhere?: boolean;
  results(songs: Song[], text: string): ReactNode;
  /** Shown while the box is empty. */
  children?: ReactNode;
}): JSX.Element {
  const app = useApp();
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const wanted = text.trim();
  const {limit, typeAnywhere} = p;
  const found = useSongSearch(wanted, limit);

  useEffect(() => {
    if (!typeAnywhere) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !/^[\p{L}\p{N}]$/u.test(e.key)) return;
      if (app.view.get().menu !== null || (e.target instanceof Element && e.target.matches(TEXT_BOX))) return;
      // The letter itself lands in the box, over the last search. It is not a shortcut here.
      e.stopImmediatePropagation();
      box.current?.focus();
      box.current?.select();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [app, typeAnywhere]);

  const first = found?.text === wanted ? found.songs[0] : undefined;
  return (
    <div className="finder">
      <input
        ref={box}
        type="search"
        aria-label={p.label}
        placeholder={p.label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && text !== '') {
            e.stopPropagation();
            setText('');
          } else if (e.key === 'Enter' && !e.repeat) {
            if (first !== undefined) p.pick(first);
            // Still searching: the text stays as it is. Nothing found: the next word replaces it.
            if (found?.text !== wanted) return;
            box.current?.select();
          }
        }}
      />
      {wanted === '' || found === null ? (
        wanted === '' && p.children
      ) : (
        <>
          {found.error !== '' && <p role="alert">{found.error}</p>}
          {found.error === '' && found.songs.length === 0 && <Empty>Nothing found.</Empty>}
          {found.songs.length > 0 && <p className="detail">{`Press Enter to take the first song and ${p.enter}.`}</p>}
          {p.results(found.songs, found.text)}
        </>
      )}
    </div>
  );
}

/** Songs in a narrow space, with one button each. */
export function PickList(p: {songs: Song[]; button: string; pick(song: Song): void}): JSX.Element {
  return (
    <ul className="files">
      {p.songs.map((song) => (
        <li key={song.id}>
          <span className="file-name">{song.title}</span>
          <span className="detail">{song.artist}</span>
          <button type="button" aria-label={`${p.button}: ${song.title}`} onClick={() => p.pick(song)}>
            {p.button}
          </button>
        </li>
      ))}
    </ul>
  );
}
