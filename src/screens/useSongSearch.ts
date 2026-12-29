import {useEffect, useState} from 'react';
import {useServer} from '../app/context';
import type {Song} from '../shared';
import {errorWords} from './useLoad';

const WAIT_MS = 200;

export interface Found {
  /** What was searched for. */
  text: string;
  songs: Song[];
  error: string;
}

/** Searches the whole library while typing. The last answer stays up until the next one is here. */
export function useSongSearch(wanted: string, limit: number): Found | null {
  const server = useServer();
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (wanted === '') return setFound(null);
    let live = true;
    const answer = (songs: Song[], error: string): void => {
      if (live) setFound({text: wanted, songs, error});
    };
    const timer = setTimeout(() => {
      server.search(wanted, limit).then(
        ({songs}) => answer(songs, ''),
        (error: unknown) => answer([], errorWords(error)),
      );
    }, WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [server, wanted, limit]);
  return found;
}
