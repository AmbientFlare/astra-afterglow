import type {Blobs} from './blobs';
import type {KeyValue} from './settings';

/**
 * Small saved texts: the settings, the login and the queue. localStorage can
 * reach the disk a minute late, so a crash would bring back an older song.
 * The database writes at once. Reading stays immediate, from memory.
 */
export async function openNotes(blobs: Blobs, old: Storage): Promise<KeyValue> {
  const notes = new Map<string, string>();
  for (const key of await blobs.keys('notes')) {
    const text = await blobs.get<string>('notes', key);
    if (text !== undefined) notes.set(key, text);
  }
  // Earlier versions kept them in localStorage.
  for (const key of Object.keys(old)) {
    const text = old.getItem(key);
    if (text !== null && !notes.has(key)) {
      await blobs.put('notes', key, text);
      notes.set(key, text);
    }
    old.removeItem(key);
  }
  return {
    getItem: (key) => notes.get(key) ?? null,
    setItem(key, text) {
      notes.set(key, text);
      // With a full disk it still counts until the window closes.
      void blobs.put('notes', key, text).catch(() => undefined);
    },
    removeItem(key) {
      notes.delete(key);
      void blobs.remove('notes', key).catch(() => undefined);
    },
  };
}
