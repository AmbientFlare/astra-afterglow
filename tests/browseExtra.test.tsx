import {act, fireEvent, screen, waitFor} from '@testing-library/react';
import {expect, test, vi} from 'vitest';
import {connectInput} from '../src/app/input';
import {ServerError} from '../src/shared';
import {fakeApp} from './fakeApp';
import {fakeServer, found, profile, song} from './fakes';
import {app, click, show, type} from './screen';

test('a long list grows at its end, and a failed page keeps what is there', async () => {
  let atEnd = (): void => undefined;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(fn: (seen: Array<{isIntersecting: boolean}>) => void) { atEnd = () => fn([{isIntersecting: true}]); }
    observe() {}
    disconnect() {}
  });
  let down = true;
  const asked: number[] = [];
  const album = (n: number) => ({id: `a${n}`, name: `Album ${n}`, artist: 'x'});
  show(await fakeApp({server: fakeServer({albums: async ({offset, limit}) => {
    if (limit !== 50) return {items: [], hasMore: false};
    asked.push(offset);
    if (offset > 0 && down) throw new ServerError('unreachable', 'Could not reach your music server.');
    return {items: Array.from({length: offset ? 1 : 50}, (_, i) => album(offset + i)), hasMore: offset === 0};
  }})}));
  click('Albums');
  await screen.findByRole('button', {name: 'Album 49'});
  // Real browsers report the end again once the page listens; this stand-in has to be asked.
  await waitFor(() => {
    act(() => atEnd());
    expect(asked).toEqual([0, 50]);
  });
  await screen.findByRole('alert');
  expect(screen.getByRole('button', {name: 'Album 0'})).toBeTruthy();
  down = false;
  click('Try again');
  await screen.findByRole('button', {name: 'Album 50'});
  expect(asked).toEqual([0, 50, 50]);
  vi.unstubAllGlobals();
});

test('holding Enter on a song in a list opens the menu for that song', async () => {
  show(await fakeApp());
  const off = connectInput(window, app, () => []);
  app.go({name: 'album', id: 'al1'});
  const row = await screen.findByRole('button', {name: 'Song 3'});
  row.focus();
  vi.useFakeTimers();
  fireEvent.keyDown(row, {key: 'Enter'});
  act(() => { vi.advanceTimersByTime(600); });
  vi.useRealTimers();
  expect(app.view.get()).toMatchObject({menu: 'song', menuSong: {id: 's3'}});
  off();
});

test('Quick Connect shows its code, then signs in', async () => {
  let approve = (): void => undefined;
  const done = new Promise<typeof profile>((r) => { approve = () => r(profile); });
  show(await fakeApp({signedIn: false, servers: {
    detect: async () => ({ok: true, servers: [{...found, signIn: ['quickConnect', 'password']}]}),
    quickConnect: async () => ({code: '123456', done, cancel() {}}),
  }}));
  type('Server address', 'music.test'); click('Connect');
  fireEvent.click(await screen.findByRole('button', {name: 'Quick Connect'}));
  await screen.findByText('123456');
  act(approve);
  await screen.findByRole('heading', {name: 'Home'});
});

test('leaving Quick Connect cancels it', async () => {
  const cancel = vi.fn();
  show(await fakeApp({signedIn: false, servers: {
    detect: async () => ({ok: true, servers: [{...found, signIn: ['quickConnect']}]}),
    quickConnect: async () => ({code: '123456', done: new Promise(() => undefined), cancel}),
  }}));
  type('Server address', 'music.test'); click('Connect');
  fireEvent.click(await screen.findByRole('button', {name: 'Quick Connect'}));
  await screen.findByText('123456');
  click('Use another address');
  expect(cancel).toHaveBeenCalledOnce();
});

test('Favorite tells the server, and a failure is explained', async () => {
  const setFavorite = vi.fn(async () => undefined);
  show(await fakeApp({server: fakeServer({setFavorite})}));
  act(() => app.view.set({menu: 'song', menuSong: song(1)}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Favorite'}));
  await screen.findByText('Added to favorites.');
  expect(setFavorite).toHaveBeenCalledWith('song', 's1', true);
  setFavorite.mockRejectedValueOnce(new ServerError('server', 'Your Fire TV was refused.'));
  act(() => app.view.set({menu: 'song', menuSong: song(2)}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Favorite'}));
  await screen.findByText('Your computer was refused.');
});

test('asking for the screen already up does not add a step to Back', async () => {
  show(await fakeApp());
  click('Search'); click('Search');
  await waitFor(() => expect(app.view.get().stack).toHaveLength(2));
});
