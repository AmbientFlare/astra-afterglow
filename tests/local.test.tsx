import {readFileSync} from 'node:fs';
import {fireEvent, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it} from 'vitest';
import type {App} from '../src/app/app';
import {levelsIn, levelsOf, scan, type PathFile} from '../src/local/scan';
import type {ScanTask} from '../src/local/scanWorker';
import {fakeApp} from './fakeApp';
import {profile} from './fakes';
import {show} from './screen';

const music = (from: string, path: string, changed = 1000): PathFile => ({
  path,
  file: new File([readFileSync(`tests/music/${from}`)], path.split('/').pop()!, {lastModified: changed}),
});
const words = (path: string, text: string): PathFile => ({path, file: new File([text], path)});
const start: PathFile[] = [
  music('v3.mp3', 'Testers/First/01.mp3'),
  music('song.flac', 'Testers/First/02.flac'),
  music('song.aac', 'Someone Else/Second Album/03 - No Tags.aac'),
  words('lists/party.m3u', '#EXTM3U\n../Testers/First/02.flac\nC:\\Music\\Testers\\First\\01.mp3\nmissing.mp3'),
  words('old/song.wma', 'x'),
  words('.hidden/song.mp3', 'x'),
];
let opened: string[];
const scanHere = (task: ScanTask, emit: Parameters<typeof scan>[0]['emit']) =>
  scan({
    folder: task.folder, known: task.known, arts: task.arts, emit,
    levels: Array.isArray(task.from) ? levelsIn(task.from) : levelsOf(task.from),
    shrink: async (picture) => {
      opened.push('picture');
      return picture;
    },
  });
let app: App;
const settled = () => waitFor(() => {
  const {scanning, report} = app.local!.state.get();
  expect([scanning, report === '']).toEqual([null, false]);
});
beforeEach(async () => {
  opened = [];
  app = await fakeApp({scan: scanHere as never});
  await app.useLocal();
  expect(await app.local!.add({name: 'Music', from: start})).toBe('');
  await settled();
});

it('finds songs, albums, artists, genres and playlist files', async () => {
  const {server} = app.local!;
  const {items} = await server.songs({offset: 0, limit: 50});
  expect(items.map((one) => [one.title, one.artist, one.album])).toEqual([
    ['Blå Song', 'The Testers', 'First Album'],
    ['Blå Song', 'The Testers', 'First Album'],
    ['No Tags', 'Someone Else', 'Second Album'],
  ]);
  expect((await server.albums({sort: 'name', offset: 0, limit: 9})).items.map((one) => [one.name, one.artist, one.songCount])).toEqual([
    ['First Album', 'Testers & Co', 2],
    ['Second Album', 'Someone Else', 1],
  ]);
  expect((await server.genres()).map((one) => one.name)).toEqual(['House', 'Techno']);
  const [list] = await server.playlists();
  expect(list).toMatchObject({name: 'party', songCount: 2, editable: false});
  expect((await server.search('bla', 5)).songs).toHaveLength(2);
  expect((await server.artist('the testers')).albums.map((one) => one.name)).toEqual(['First Album']);
  expect(app.local!.state.get().report).toBe('Music: 3 new or changed songs. 1 song of a kind that browsers cannot play.');
  // Once per album, not once per song.
  expect(opened).toEqual(['picture']);
});

it('opens only what changed when it looks again', async () => {
  const [{id}] = app.local!.state.get().folders;
  const before = (await app.local!.server.songs({offset: 0, limit: 9})).items;
  const later = [...start.slice(1), music('v4.mp3', 'New/Fresh.mp3')];
  for (const one of later.slice(0, 2)) one.file.slice = () => expect.fail('opened again');
  expect(await app.local!.add({name: 'Other', from: later}, id)).toContain('Choose the one named Music');
  await app.local!.add({name: 'Music', from: later}, id);
  await waitFor(() => expect(app.local!.state.get().report).toBe('Music: 1 new or changed song, 1 gone. 1 song of a kind that browsers cannot play.'));
  await settled();
  const after = (await app.local!.server.songs({offset: 0, limit: 9})).items;
  expect(after).toHaveLength(3);
  expect(after.some((one) => one.id === before.find((old) => old.id.endsWith('02.flac'))!.id)).toBe(true);
});

it('keeps favorites, own playlists and what was played', async () => {
  const {server} = app.local!;
  const [a, b, c] = (await server.songs({offset: 0, limit: 9})).items;
  await server.setFavorite('song', a.id, true);
  expect((await server.songs({favorite: true, offset: 0, limit: 9})).items.map((one) => one.id)).toEqual([a.id]);
  const list = await server.createPlaylist('Mine', [a.id, b.id]);
  await server.addToPlaylist(list.id, [c.id]);
  await server.movePlaylistSong(list.id, c, 2, 0);
  await server.removeFromPlaylist(list.id, a, 1);
  await server.renamePlaylist!(list.id, 'Ours');
  expect((await server.playlist(list.id)).songs.map((one) => one.id)).toEqual([c.id, b.id]);
  await expect(server.removeFromPlaylist(list.id, a, 0)).rejects.toThrow('has changed');
  await server.report({song: c, type: 'stop', playedMs: 200_000} as never);
  expect((await server.albums({sort: 'recent', offset: 0, limit: 9})).items.map((one) => one.name)).toEqual(['Second Album']);
  await server.deletePlaylist(list.id);
  expect((await server.playlists()).map((one) => one.name)).toEqual(['party']);
});

it('gives the file of a song, and nothing for one that is gone', async () => {
  const [song] = (await app.local!.server.songs({offset: 0, limit: 1})).items;
  const {url} = app.local!.server.stream(song, () => true);
  expect((await app.local!.file(url))?.size).toBeGreaterThan(1000);
  expect(await app.local!.file(`${url}x`)).toBeUndefined();
});

it('goes back to the server without signing in again, and forgets a removed folder', async () => {
  expect(app.waiting()?.id).toBe(profile.id);
  await app.useServer();
  expect(app.view.get().server?.profile.id).toBe(profile.id);
  await app.useLocal();
  await app.local!.remove(app.local!.state.get().folders[0].id);
  expect((await app.local!.server.songs({offset: 0, limit: 9})).items).toEqual([]);
  expect(await app.local!.server.playlists()).toEqual([]);
});

it('shows the folder in Settings and offers the way back', async () => {
  show(app);
  app.go({name: 'settings'});
  expect(await screen.findByText('Music folders')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name: 'Remove Music'}));
  expect(await screen.findByRole('button', {name: 'Choose a music folder'})).toBeTruthy();
  expect(screen.getByRole('button', {name: `Back to ${profile.product}`})).toBeTruthy();
});

it('keeps the songs of a folder inside that could not be read', async () => {
  const bad = {path: 'Gone/', files: [], broken: true};
  const end = await scan({
    folder: 'f', known: new Map([['f/Gone/a.mp3', '1 1'], ['f/b.mp3', '1 1']]), arts: new Set(),
    levels: (async function* () { yield {path: '', files: []}; yield bad; })(), shrink: async () => null, emit() {},
  });
  expect(end.gone).toEqual(['f/b.mp3']);
});
