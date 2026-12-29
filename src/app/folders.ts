import type {OwnFile, SongPictures} from '../contracts';
import type {Song} from '../shared';
import {OWN} from '../visuals/art';
import type {App} from './app';
import {reloadOwn} from './pictures';

/** How a choice of pictures is written down: one folder, or one file. */
export const FOLDER = 'folder:';
export const ofFolder = (id: string): string => FOLDER + id;
export const ofFile = (id: string): string => OWN + id;

/** The files a choice stands for. None when it was removed or is empty. */
export function filesOf(own: OwnFile[], choice: string): OwnFile[] {
  if (choice.startsWith(FOLDER)) return own.filter((file) => file.folder === choice.slice(FOLDER.length));
  return own.filter((file) => ofFile(file.id) === choice);
}

export function makeFolder(app: App, name: string): string {
  const id = crypto.randomUUID();
  app.settings.set({folders: [...app.settings.get().folders, {id, name}]});
  return id;
}

export function renameFolder(app: App, id: string, name: string): void {
  app.settings.set({folders: app.settings.get().folders.map((one) => (one.id === id ? {id, name} : one))});
}

/** The pictures in it stay, outside any folder. */
export async function removeFolder(app: App, id: string): Promise<void> {
  for (const file of app.pictures.get().own) {
    if (file.folder === id) await app.files.move(file.id, '');
  }
  const {folders, picturesFrom} = app.settings.get();
  app.settings.set({
    folders: folders.filter((one) => one.id !== id),
    picturesFrom: picturesFrom === ofFolder(id) ? 'all' : picturesFrom,
  });
  forget(app, ofFolder(id));
  await reloadOwn(app);
}

export async function removeFile(app: App, id: string): Promise<void> {
  await app.files.remove(id);
  forget(app, ofFile(id));
  await reloadOwn(app);
}

/** Every song that had it keeps its other pictures. */
function forget(app: App, choice: string): void {
  const songPictures = app.settings.get().songPictures.flatMap((one) => {
    const show = choicesOf(one).filter((other) => other !== choice);
    return show.length > 0 ? [{...one, show}] : [];
  });
  app.settings.set({songPictures});
}

/** Songs saved before they could have several hold just one. */
export const choicesOf = ({show}: SongPictures): string[] => (typeof show === 'string' ? [show] : show);

function keyOf(app: App, song: Song | undefined): string {
  const server = app.view.get().server?.profile.id;
  return song === undefined || server === undefined ? '' : `${server}/${song.id}`;
}

/** The folders and files chosen for this song. */
export function choicesFor(app: App, song: Song | undefined): string[] {
  const key = keyOf(app, song);
  const saved = app.settings.get().songPictures.find((one) => one.key === key);
  return saved === undefined ? [] : choicesOf(saved);
}

/** Adds a folder or file to a song's pictures, or takes it out. */
export function togglePictures(app: App, song: Song, choice: string): void {
  const now = choicesFor(app, song);
  setPictures(app, song, now.includes(choice) ? now.filter((one) => one !== choice) : [...now, choice]);
}

/** None goes back to the pictures all songs use. */
export function setPictures(app: App, song: Song, show: string[]): void {
  const key = keyOf(app, song);
  if (key === '') return;
  const others = app.settings.get().songPictures.filter((one) => one.key !== key);
  const made = {key, title: song.title, artist: song.artist, show};
  app.settings.set({songPictures: show.length === 0 ? others : [...others, made]});
}
