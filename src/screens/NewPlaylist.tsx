import {useRef, useState, type JSX} from 'react';
import {useServer} from '../app/context';
import type {Playlist} from '../shared';
import {errorWords} from './useLoad';

export function NewPlaylist(p: {songIds: string[]; made(playlist: Playlist): void}): JSX.Element {
  const server = useServer();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const busy = useRef(false);
  const make = async (): Promise<void> => {
    if (busy.current || name.trim() === '') return;
    busy.current = true;
    try {
      p.made(await server.createPlaylist(name.trim(), p.songIds));
    } catch (error) {
      setProblem(errorWords(error));
    }
    busy.current = false;
  };
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <input
        aria-label="New playlist name"
        placeholder="New playlist name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={name.trim() === ''}>
        Make playlist
      </button>
      {problem !== '' && <p role="alert">{problem}</p>}
    </form>
  );
}
