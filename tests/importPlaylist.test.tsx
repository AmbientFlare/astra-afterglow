import {fireEvent, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, test, vi} from 'vitest';
import {fakeApp} from './fakeApp';
import {fakeServer, song} from './fakes';
import {app, click, show, type} from './screen';

const made = {id: 'new', name: 'Gym', songCount: 1, editable: true};
let broken = false;
const server = {
  findSongs: vi.fn(async (title: string) => {
    if (title === 'Third' && broken) throw new Error('off');
    if (title === 'First') return [song(1, {title: 'First', artist: 'Ann'})];
    if (title === 'Second') return [song(2, {title: 'Second (Live)', artist: 'Ann'})];
    if (title === 'Third') return [song(3, {title: 'Third', artist: 'Ann'})];
    return [];
  }),
  createPlaylist: vi.fn(async (_name: string, _ids: string[]) => made),
};
beforeEach(async () => {
  vi.clearAllMocks();
  broken = false;
  show(await fakeApp({server: fakeServer(server)}));
});
const csv = (...titles: string[]) => ['Track Name,Artist Name(s)', ...titles.map((t) => `${t},Ann`)].join('\n');
const give = (...files: File[]) => fireEvent.change(screen.getByLabelText('Playlist files'), {target: {files}});
const start = () => {
  click('Playlists');
  click('Import a playlist');
};
const ids = () => server.createPlaylist.mock.calls[0];

test('a file becomes a playlist, with the doubtful song asked about and the missing one named', async () => {
  start();
  give(new File([csv('First', 'Second', 'Nowhere')], 'my_gym.csv'));
  await screen.findByText('You have 2 of 3 songs');
  expect(screen.getByText('Nowhere')).toBeTruthy();
  expect(screen.getByText(/different version \(live\)/)).toBeTruthy();
  type('Playlist name', 'Gym');
  click('Save playlist');
  await waitFor(() => expect(app.view.get().stack.at(-1)).toEqual({name: 'playlist', id: 'new'}));
  expect(ids()).toEqual(['Gym', ['s1', 's2']]);
  expect(app.view.get().stack.some((r) => r.name === 'importPlaylist')).toBe(false);
});

test('a doubtful song can be left out', async () => {
  start();
  give(new File([csv('First', 'Second')], 'my_gym.csv'));
  fireEvent.click(await screen.findByRole('checkbox', {name: /Second/}));
  screen.getByText('You have 1 of 2 songs');
  click('Save playlist');
  await waitFor(() => expect(server.createPlaylist).toHaveBeenCalled());
  expect(ids()).toEqual(['my gym', ['s1']]);
});

test('a server that did not answer can be asked again', async () => {
  broken = true;
  start();
  give(new File([csv('First', 'Third')], 'x.csv'));
  await screen.findByText(/did not answer about 1 song/);
  broken = false;
  click('Look again');
  await screen.findByText('You have both songs');
  expect(server.findSongs.mock.calls.map(([t]) => t)).toEqual(['First', 'Third', 'Third']);
});

test('several playlists come one at a time', async () => {
  start();
  give(new File([csv('First')], 'one.csv'), new File([csv('Third')], 'two.csv'));
  fireEvent.click(await screen.findByRole('button', {name: /^one/}));
  await screen.findByText('You have the song');
  click('Save playlist');
  await screen.findByRole('button', {name: /^two/});
  expect(screen.queryByRole('button', {name: /^one/})).toBeNull();
});

test('says so when a file holds no playlist, or nothing is in the library', async () => {
  start();
  give(new File(['hello'], 'notes.csv'));
  await screen.findByText(/No playlist found in notes.csv/);
  give(new File([csv('Nowhere')], 'x.csv'));
  await screen.findByText('None of these songs are in your library');
  expect(screen.queryByRole('button', {name: 'Save playlist'})).toBeNull();
});

test('the DJ page has it too', () => {
  click('Psychedelic DJ');
  click('Import a playlist');
  expect(app.view.get().stack.at(-1)).toEqual({name: 'importPlaylist'});
});
