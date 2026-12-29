import {memo, useEffect, useId, useRef, useState, type JSX, type KeyboardEvent} from 'react';
import {useApp, usePlayer} from '../app/context';
import {comingUp, loadOn} from '../app/controls';
import type {Desk} from '../app/desk';
import type {Song} from '../shared';
import {useSongSearch} from './useSongSearch';

/** More than this is easier to find by typing. */
const MOST_COMING = 100;
const MOST_FOUND = 20;

/**
 * The song box of a deck. It opens to what comes next in the queue, and typing
 * searches the whole library. Drawn apart from the deck: that changes all the
 * time, and an open list must hold still.
 */
export const DeckPick = memo(function DeckPick(p: {label: string; title: string; desk: Desk; side: number; off: boolean}): JSX.Element {
  const app = useApp();
  usePlayer();
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const wanted = text.trim();
  const found = useSongSearch(wanted, MOST_FOUND);
  const coming = open ? comingUp(app, p.desk).slice(0, MOST_COMING) : [];
  const rows: Array<{key: string; song: Song}> = wanted === '' ? coming : (found?.songs ?? []).map((song) => ({key: song.id, song}));
  const settled = wanted === '' || found?.text === wanted;
  const note = wanted === '' ? 'The queue is empty. Type to find a song.' : !settled ? 'Searching…' : found?.error || 'Nothing found.';

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({block: 'nearest'});
  }, [at, open]);

  const close = (): void => {
    setOpen(false);
    setText('');
    setAt(0);
  };
  const load = (song: Song, key: string): void => {
    close();
    loadOn(app, p.desk, p.side, song, key);
  };
  const press = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setAt(Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && !e.repeat && open && settled && rows[at]) {
      load(rows[at].song, rows[at].key);
    }
  };

  return (
    <div className="deck-pick">
      <input
        type="text"
        role="combobox"
        aria-label={p.label}
        aria-expanded={open}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={open && rows[at] ? `${id}-${at}` : undefined}
        autoComplete="off"
        disabled={p.off}
        placeholder="Search for a song"
        value={open ? text : p.title}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={press}
        onChange={(e) => {
          setOpen(true);
          setText(e.target.value);
          setAt(0);
        }}
      />
      {open && !p.off && (
        // Pressing in the list must not take the typing away from the box.
        <div className="deck-list" onMouseDown={(e) => e.preventDefault()}>
          {rows.length === 0 ? <p className="detail">{note}</p> : <p className="detail">{wanted === '' ? 'Next in the queue' : 'From all songs'}</p>}
          <ul role="listbox" id={id} aria-label="Songs" ref={list}>
            {rows.map(({key, song}, i) => (
              <li key={key} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={() => load(song, key)}>
                <span className="file-name">{song.title}</span>
                <span className="detail">{song.artist}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
});
