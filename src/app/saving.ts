import type {SavedPlaylist} from '../contracts';
import {ServerError, type Playlist} from '../shared';
import type {Progress} from '../store/eventSaver';
import {createStore, type Store} from '../store/store';
import {plainWords} from '../servers/words';
import type {App} from './app';

/** The save running now, or the last one. Kept off the page, so leaving it loses nothing. */
export interface Saving {
  serverId: string;
  name: string;
  running: boolean;
  progress: Progress | null;
  error: string;
  result: SavedPlaylist | null;
}

const none: Saving = {serverId: '', name: '', running: false, progress: null, error: '', result: null};
const stops = new WeakMap<App, AbortController>();
const stores = new WeakMap<App, Store<Saving>>();

export function savingOf(app: App): Store<Saving> {
  let store = stores.get(app);
  if (store === undefined) {
    store = createStore(none);
    stores.set(app, store);
  }
  return store;
}

/** One playlist at a time. */
export async function startSaving(app: App, playlist: Playlist): Promise<void> {
  const store = savingOf(app);
  if (store.get().running) return;
  const serverId = app.view.get().server?.profile.id ?? '';
  store.set({...none, serverId, name: playlist.name, running: true});
  const stop = new AbortController();
  stops.set(app, stop);
  try {
    const result = await app.saveForEvent(playlist, (progress) => store.set({progress}), stop.signal);
    store.set({result, running: false});
  } catch (error) {
    const words = error instanceof ServerError ? plainWords(error.message) : 'This playlist could not be saved.';
    store.set({error: words, running: false});
  }
}

/** What is saved already stays. */
export function stopSaving(app: App): void {
  stops.get(app)?.abort();
}
