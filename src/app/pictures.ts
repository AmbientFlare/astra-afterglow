import type {OwnFile, ShowState} from '../contracts';
import type {App} from './app';
import {choicesFor, filesOf, ofFile} from './folders';
import {rotationOf, stepInRotation} from './rotation';

const CHANGE_MS = 5 * 60_000;

/** What the visuals can show right now. */
export interface Pictures {
  own: OwnFile[];
  cover: string;
  fan: string[];
}

/** What was picked for this song first, then the folder in use, then what goes with the song. */
export function picturesFor(app: App): Pick<ShowState, 'pictures' | 'cover' | 'fan'> {
  const {own, cover, fan} = app.pictures.get();
  const {pictures, picturesFrom} = app.settings.get();
  const {queue, index} = app.player.getState();
  const chosen = choicesFor(app, queue[index]?.song);
  const picked = [...new Set(chosen.flatMap((choice) => filesOf(own, choice)))];
  const usual = picturesFrom === 'all' ? own : filesOf(own, picturesFrom);
  const mine = (picked.length > 0 ? picked : usual).map((file) => ofFile(file.id));
  const artist = pictures === 'artist' && fan.length > 0;
  return {
    pictures: mine.length > 0 ? mine : artist ? fan : cover === '' ? [] : [cover],
    cover,
    fan: fan[0] ?? '',
  };
}

export async function reloadOwn(app: App): Promise<void> {
  const files = await app.files.list();
  app.pictures.set({own: files.filter((file) => file.kind !== 'audio')});
}

/** Follows the song: its pictures, and a new visual when the person wants one. */
export function connectPictures(app: App): () => void {
  let songId = '';
  let artistId = '';
  const change = (): void => {
    if (app.view.get().menu === 'visual') return;
    const settings = app.settings.get();
    const visual = stepInRotation(rotationOf(settings), settings.visual, 1);
    if (visual !== settings.visual) app.settings.set({visual, lookId: ''});
  };
  const follow = (): void => {
    const {queue, index} = app.player.getState();
    const song = queue[index]?.song;
    const {server} = app.view.get();
    if (song === undefined || server === null) return;
    const cover = song.artId === undefined ? '' : server.artUrl(song.artId, 800);
    if (cover !== app.pictures.get().cover) app.pictures.set({cover});
    if (song.id !== songId) {
      if (songId !== '' && app.settings.get().changeVisual === 'song') change();
      songId = song.id;
    }
    const artist = song.artistId ?? '';
    if (artist === artistId) return;
    artistId = artist;
    app.pictures.set({fan: []});
    if (artist === '') return;
    server.fanArt(artist).then(
      (fan) => {
        if (artist === artistId) app.pictures.set({fan});
      },
      () => undefined,
    );
  };
  void reloadOwn(app).catch(() => undefined);
  follow();
  const offs = [app.player.subscribe(follow), app.view.subscribe(follow)];
  const timer = setInterval(() => {
    if (app.settings.get().changeVisual === 'minutes' && app.player.getState().phase === 'playing') change();
  }, CHANGE_MS);
  return () => {
    clearInterval(timer);
    for (const off of offs) off();
  };
}
