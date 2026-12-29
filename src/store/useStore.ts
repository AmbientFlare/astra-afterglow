import {useSyncExternalStore} from 'react';
import type {Store} from './store';

/** Reads a Store in React. Re-renders when the store changes. */
export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}