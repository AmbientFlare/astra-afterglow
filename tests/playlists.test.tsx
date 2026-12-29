import {fireEvent, screen, waitFor, within} from '@testing-library/react';
import {beforeEach, expect, test, vi} from 'vitest';
import {connectInput} from '../src/app/input';
import {ServerError} from '../src/shared';
import {fakeApp} from './fakeApp';
import {fakeServer, song, songs} from './fakes';
import {app, click, show, type} from './screen';

const party = {id: 'pl1', name: 'Party', songCount: 3, editable: true};
const titles = () => app.player.getState().queue.map((one) => one.song.title);
const server = {
  search: vi.fn(async (text: string) => ({artists: [], albums: [], songs: text === 'none' ? [] : [song(7, {title: `${text} one`}), song(8, {title: `${text} two`})]})),
  createPlaylist: vi.fn(async (name: string) => ({...party, id: 'new', name})),
  addToPlaylist: vi.fn(async () => undefined),
  removeFromPlaylist: vi.fn(async () => undefined),
  movePlaylistSong: vi.fn(async () => undefined),
  deletePlaylist: vi.fn(async () => undefined),
  renamePlaylist: vi.fn(async () => undefined),
};
beforeEach(async () => {
  vi.clearAllMocks();
  show(await fakeApp({server: fakeServer(server)}));
  app.settings.set({whenQueueEnds: 'stop'});
});
const box = () => screen.getByLabelText<HTMLInputElement>('Type to find a song');

test('songs: typing anywhere searches, and never sets off a shortcut', async () => {
  const off = connectInput(window, app);
  click('Songs');
  await screen.findByRole('button', {name: 'Song 1'});
  fireEvent.keyDown(document.body, {key: 'b'});
  expect(document.activeElement).toBe(box());
  expect(app.view.get().black).toBe(false);
  type('Type to find a song', 'blue');
  await screen.findByRole('button', {name: 'blue one'});
  expect(server.search).toHaveBeenCalledWith('blue', 100);
  expect(screen.queryByRole('button', {name: 'Song 1'})).toBeNull();
  fireEvent.keyDown(box(), {key: 'Escape'});
  await screen.findByRole('button', {name: 'Song 1'});
  expect(app.view.get().stack.at(-1)).toEqual({name: 'songs'});
  click('Albums');
  fireEvent.keyDown(document.body, {key: 'b'});
  expect(app.view.get().black).toBe(true);
  off();
});

test('songs: Enter and the button add to the queue, one search after another', async () => {
  app.player.play([songs[0]], {context: {type: 'songs', name: 'x'}});
  click('Songs');
  type('Type to find a song', 'red');
  fireEvent.keyDown(box(), {key: 'Enter'});
  expect(titles()).toEqual(['Song 1']);
  await screen.findByRole('button', {name: 'red one'});
  fireEvent.keyDown(box(), {key: 'Enter'});
  type('Type to find a song', 'green');
  fireEvent.click(await screen.findByRole('button', {name: 'Add to queue: green two'}));
  expect(titles()).toEqual(['Song 1', 'red one', 'green two']);
  expect(app.player.getState().index).toBe(0);
  type('Type to find a song', 'none');
  await screen.findByText('Nothing found.');
  box().setSelectionRange(4, 4);
  fireEvent.keyDown(box(), {key: 'Enter'});
  expect(box().selectionStart).toBe(0);
});

test('dj: a playlist loads in one click, or joins the queue', async () => {
  click('Psychedelic DJ');
  fireEvent.click(await screen.findByRole('button', {name: 'Play now: Party'}));
  await waitFor(() => expect(titles()).toEqual(['Song 1', 'Song 2', 'Song 3']));
  expect(app.player.getState().context).toMatchObject({type: 'playlist', name: 'Party'});
  click('Add to queue: Party');
  await waitFor(() => expect(titles()).toHaveLength(6));
  type('Find a song to add', 'sky');
  fireEvent.click(await screen.findByRole('button', {name: 'Add to queue: sky one'}));
  expect(titles()[6]).toBe('sky one');
  // An empty box shows the queue again.
  expect(screen.queryByRole('button', {name: 'Remove sky one'})).toBeNull();
  type('Find a song to add', '');
  await screen.findByRole('button', {name: 'Remove sky one'});
});

test('the queue becomes a new playlist, and a double-click makes only one', async () => {
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  click('Psychedelic DJ');
  click('Save the queue as a playlist');
  const dialog = within(await screen.findByRole('dialog', {name: 'Add to a playlist'}));
  fireEvent.change(dialog.getByLabelText('New playlist name'), {target: {value: ' Tonight '}});
  const make = dialog.getByRole('button', {name: 'Make playlist'});
  fireEvent.click(make);
  fireEvent.click(make);
  await screen.findByText('3 songs were added to Tonight.');
  expect(server.createPlaylist.mock.calls).toEqual([['Tonight', ['s1', 's2', 's3']]]);
});

test('a song goes into a playlist from its menu, and a refusal stays on screen', async () => {
  click('Songs');
  fireEvent.contextMenu(await screen.findByRole('button', {name: 'Song 2'}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Add to playlist'}));
  server.addToPlaylist.mockRejectedValueOnce(new ServerError('unreachable', 'Could not reach your music server.'));
  fireEvent.click(await screen.findByRole('button', {name: 'Party'}));
  await screen.findByText('Could not reach your music server.');
  click('Party');
  await screen.findByText('Song 2 was added to Party.');
  expect(server.addToPlaylist).toHaveBeenLastCalledWith('pl1', ['s2']);
});

test('a playlist can be made, filled, put in order, renamed and deleted', async () => {
  click('Playlists');
  type('New playlist name', 'Mine');
  click('Make playlist');
  await waitFor(() => expect(app.view.get().stack.at(-1)).toEqual({name: 'playlist', id: 'new'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Edit playlist'}));
  type('Find songs to add', 'moon');
  fireEvent.click(await screen.findByRole('button', {name: 'Add: moon one'}));
  await screen.findByText('4 songs');
  // Quick changes wait for each other, so each one asks for the right row.
  const off = connectInput(window, app);
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
  click('Move Song 1');
  fireEvent.keyDown(document.activeElement!, {key: 'ArrowDown'});
  fireEvent.keyDown(document.activeElement!, {key: 'ArrowDown'});
  off();
  click('Remove Song 2');
  await screen.findByText('3 songs');
  expect(server.movePlaylistSong.mock.calls.map((c: unknown[]) => c.slice(2))).toEqual([[0, 1], [1, 2]]);
  expect(server.removeFromPlaylist).toHaveBeenCalledWith('pl1', songs[1], 0);
  type('Playlist name', 'Better');
  click('Rename');
  await screen.findByRole('heading', {name: 'Better'});
  click('Delete this playlist');
  expect(server.deletePlaylist).not.toHaveBeenCalled();
  click('Yes, delete it');
  await screen.findByText('Better was deleted.');
  expect(app.view.get().stack.at(-1)).toEqual({name: 'playlists'});
});

test('a change the server refuses is taken back, and so are those behind it', async () => {
  click('Playlists');
  fireEvent.click(await screen.findByRole('button', {name: /Party/}));
  fireEvent.click(await screen.findByRole('button', {name: 'Edit playlist'}));
  server.removeFromPlaylist.mockRejectedValueOnce(new ServerError('unreachable', 'Could not reach your music server.'));
  click('Remove Song 1');
  click('Remove Song 3');
  expect(screen.queryByRole('button', {name: 'Remove Song 1'})).toBeNull();
  await screen.findByRole('button', {name: 'Remove Song 1'});
  screen.getByRole('button', {name: 'Remove Song 3'});
  screen.getByText('Could not reach your music server.');
  expect(server.removeFromPlaylist).toHaveBeenCalledTimes(1);
});
