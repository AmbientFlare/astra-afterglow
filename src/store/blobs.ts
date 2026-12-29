export type Table =
  | 'files' | 'songs' | 'art' | 'playlists' | 'notes'
  // Music folders on this computer: what is known about them, never the songs themselves.
  | 'localFolders' | 'localSongs' | 'localLists' | 'localMarks'
  // What was found out about songs by listening to them.
  | 'shapes'
  // Places and corrections that somebody marked in songs.
  | 'marks'
  // Pieces of songs on the grab pads.
  | 'grabs';

export interface Blobs {
  put(t: Table, id: string, value: unknown): Promise<void>;
  get<T>(t: Table, id: string): Promise<T | undefined>;
  all<T>(t: Table): Promise<T[]>;
  keys(t: Table): Promise<string[]>;
  remove(t: Table, id: string): Promise<void>;
  /** Many at once: all of it happens, or none. */
  change(t: Table, put: Array<[id: string, value: unknown]>, remove?: string[]): Promise<void>;
}

const TABLES: readonly Table[] = [
  'files', 'songs', 'art', 'playlists', 'notes', 'localFolders', 'localSongs', 'localLists', 'localMarks', 'shapes', 'marks', 'grabs',
];

/** One IndexedDB database, one object store per table. */
export function openBlobs(name = 'afterglow'): Promise<Blobs> {
  return new Promise<Blobs>((resolve, reject) => {
    const opening = indexedDB.open(name, 5);
    opening.onupgradeneeded = () => {
      const db = opening.result;
      for (const t of TABLES) {
        if (!db.objectStoreNames.contains(t)) {
          db.createObjectStore(t);
        }
      }
    };
    opening.onsuccess = () => {
      const db = opening.result;
      // A newer version of the plugin in another window may change the tables.
      db.onversionchange = () => db.close();
      resolve(makeBlobs(db));
    };
    opening.onerror = () => reject(opening.error);
  });
}

function makeBlobs(db: IDBDatabase): Blobs {
  /**
   * Every operation resolves when its transaction completes, so a put that
   * fills the disk rejects with the transaction's own error (QuotaExceededError).
   */
  const run = <T>(t: Table, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const tx = db.transaction(t, mode);
      const req = work(tx.objectStore(t));
      let value: T;
      req.onsuccess = () => {
        value = req.result as T;
      };
      tx.oncomplete = () => resolve(value);
      // No onerror here: tx.error can still be null when it fires; onabort follows with the real error.
      tx.onabort = () => reject(tx.error ?? new Error(`The ${t} transaction was aborted.`));
    });
  return {
    put: (t: Table, id: string, value: unknown) => run<void>(t, 'readwrite', (s) => s.put(value, id)),
    get: <T>(t: Table, id: string) => run<T | undefined>(t, 'readonly', (s) => s.get(id)),
    all: <T>(t: Table) => run<T[]>(t, 'readonly', (s) => s.getAll()),
    keys: (t: Table) => run<IDBValidKey[]>(t, 'readonly', (s) => s.getAllKeys()).then((ks) => ks.map(String)),
    remove: (t: Table, id: string) => run<void>(t, 'readwrite', (s) => s.delete(id)),
    change: (t: Table, put: Array<[string, unknown]>, remove: string[] = []) =>
      put.length + remove.length === 0
        ? Promise.resolve()
        : new Promise<void>((resolve, reject) => {
            const tx = db.transaction(t, 'readwrite');
            const store = tx.objectStore(t);
            for (const [id, value] of put) store.put(value, id);
            for (const id of remove) store.delete(id);
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error ?? new Error(`The ${t} transaction was aborted.`));
          }),
  };
}