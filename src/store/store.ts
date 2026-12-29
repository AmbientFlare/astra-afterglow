export interface Store<T> {
  get(): T;
  set(patch: Partial<T>): void;
  subscribe(fn: () => void): () => void;
}

/**
 * A tiny observable state holder. `set` always makes a new object, so React
 * sees the change and re-renders.
 */
export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get() {
      return state;
    },
    set(patch: Partial<T>) {
      state = {...state, ...patch};
      for (const fn of [...listeners]) {
        fn();
      }
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}