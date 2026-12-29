import {fireEvent, screen, within} from '@testing-library/react';
import {expect, test} from 'vitest';
import {ServerError} from '../src/shared';
import {fakeApp} from './fakeApp';
import {fakeServer, songs} from './fakes';
import {app, click, show, type} from './screen';

test('albums: open one and play from the second song', async () => {
  show(await fakeApp());
  click('Albums'); fireEvent.click(await screen.findByRole('button', {name: 'First Album'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Song 2'}));
  expect(app.player.getState()).toMatchObject({index: 1, context: {type: 'album', id: 'al1'}});
  expect(app.player.getState().queue).toHaveLength(3);
  expect(within(screen.getByRole('contentinfo')).getByRole('button', {name: 'Open player: Song 2'})).toBeTruthy();
});
test('a server that is down shows why, and Try again works', async () => {
  let up = false;
  const ok = fakeServer();
  show(await fakeApp({server: fakeServer({playlists: async () => { if (!up) throw new ServerError('unreachable', 'Could not reach your music server.'); return ok.playlists(); }})}));
  click('Playlists');
  expect((await screen.findByRole('alert')).textContent).toContain('Could not reach your music server.');
  up = true; click('Try again');
  await screen.findByRole('button', {name: 'Party'});
});
test('search says when there is nothing', async () => {
  show(await fakeApp({server: fakeServer({search: async () => ({artists: [], albums: [], songs: []})})}));
  click('Search'); type('Search your music', 'zzz');
  await screen.findByText('Nothing found.');
});
test('right-click opens the song menu for that song', async () => {
  show(await fakeApp());
  app.player.play([songs[0]], {context: {type: 'songs', name: 'x'}});
  click('Search'); type('Search your music', 'song');
  fireEvent.contextMenu(await screen.findByRole('button', {name: 'Song 3'}));
  fireEvent.click(await screen.findByRole('menuitem', {name: 'Add to queue'}));
  expect(app.player.getState().queue.map((q) => q.song.title)).toEqual(['Song 1', 'Song 3']);
  expect(screen.queryByRole('menu')).toBe(null);
});
