import {useCallback, useEffect, useRef, useState} from 'react';
import {plainWords} from '../servers/words';
import {ServerError, type Page} from '../shared';

/** Server errors are written for people; anything else is not. */
export function errorWords(error: unknown): string {
  return error instanceof ServerError ? plainWords(error.message) : 'Something went wrong.';
}

export interface Loaded<T> {
  data?: T;
  error?: string;
  retry(): void;
}

/** Ignores an answer that arrives after `deps` change or the page closes. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<{data?: T; error?: string}>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({});
    load().then(
      (data) => {
        if (live) setState({data});
      },
      (error: unknown) => {
        if (live) setState({error: errorWords(error)});
      },
    );
    return () => {
      live = false;
    };
  }, [...deps, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return {...state, retry};
}

export const PAGE_SIZE = 50;

export interface Pages<T> {
  items: T[];
  loading: boolean;
  error?: string;
  hasMore: boolean;
  /** Loads the next page, or tries a failed one again. */
  more(): void;
}

/** A long list, one page at a time. A failed page keeps what is already there. */
export function usePages<T extends {id: string}>(
  load: (offset: number, limit: number) => Promise<Page<T>>,
): Pages<T> {
  const [state, setState] = useState<Omit<Pages<T>, 'more'>>({items: [], loading: true, hasMore: true});
  const latest = useRef(load);
  latest.current = load;
  // How many the server has sent, repeats included: where the next page starts.
  const received = useRef(0);
  const busy = useRef(false);
  const live = useRef(true);

  const more = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setState((s) => ({...s, loading: true, error: undefined}));
    latest.current(received.current, PAGE_SIZE).then(
      (page) => {
        busy.current = false;
        if (!live.current) return;
        received.current += page.items.length;
        setState((s) => {
          // An album added while scrolling sends some items twice.
          const seen = new Set(s.items.map((item) => item.id));
          const fresh = page.items.filter((item) => !seen.has(item.id));
          return {
            items: [...s.items, ...fresh],
            loading: false,
            // A server that says "more" but sends nothing would be asked forever.
            hasMore: page.hasMore && page.items.length > 0,
          };
        });
      },
      (error: unknown) => {
        busy.current = false;
        if (live.current) setState((s) => ({...s, loading: false, error: errorWords(error)}));
      },
    );
  }, []);

  useEffect(() => {
    live.current = true;
    more();
    return () => {
      live.current = false;
    };
  }, [more]);

  return {...state, more};
}
