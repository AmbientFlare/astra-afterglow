import {act, fireEvent, screen, waitFor, within} from '@testing-library/react';
import {expect, test} from 'vitest';
import {fakeApp} from './fakeApp';
import {fakeServer, songs} from './fakes';
import {app, click, show} from './screen';

const playing = {context: {type: 'songs' as const, name: 'x'}};
test('Home and Player each use their own look', async () => {
  show(await fakeApp());
  expect(document.querySelector('[data-look]')!.getAttribute('data-look')).toBe('familiar');
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  fireEvent.click(await screen.findByRole('button', {name: 'Open player: Song 1'}));
  await waitFor(() => expect(document.querySelector('[data-look]')!.getAttribute('data-look')).toBe('big'));
  await screen.findByText('First line');
});
test('player: says when a song has no lyrics', async () => {
  show(await fakeApp({server: fakeServer({lyrics: async () => []})}));
  act(() => { app.player.play(songs, playing); app.go({name: 'player'}); });
  await screen.findByText('No lyrics for this song.');
});
test('queue: jump to a song and remove one', async () => {
  show(await fakeApp());
  act(() => { app.player.play(songs, playing); app.view.set({menu: 'queue'}); });
  const queue = within(screen.getByRole('region', {name: 'Queue'}));
  fireEvent.click(queue.getByRole('button', {name: 'Remove Song 2'}));
  fireEvent.click(queue.getByRole('button', {name: 'Song 3'}));
  expect(app.player.getState().queue.map((q) => q.song.title)).toEqual(['Song 1', 'Song 3']);
  expect(app.player.getState().index).toBe(1);
});
test('visual menu: pick a visual and a room light', async () => {
  show(await fakeApp());
  act(() => app.view.set({menu: 'visual'}));
  click('Melt'); click('Bright');
  expect(app.settings.get()).toMatchObject({visual: 'melt', light: 'bright'});
});
test('help lists every command with its key', async () => {
  show(await fakeApp());
  act(() => app.view.set({menu: 'help'}));
  const help = screen.getByRole('dialog', {name: 'Keys'}).textContent!;
  ['Blackout', 'Previous / next visual', 'Room light', 'Song options', 'Visual options', 'Play / pause', 'Previous / next song',
    'Move within the song', 'Full screen', 'Pick a visual directly', 'Search', 'Back', 'Show all keys'].forEach((t) => expect(help).toContain(t));
});
test('settings: looks and crossfade', async () => {
  show(await fakeApp());
  click('Settings');
  fireEvent.change(screen.getByLabelText('Home look'), {target: {value: 'big'}});
  fireEvent.change(screen.getByLabelText('Crossfade'), {target: {value: '12'}});
  expect(app.settings.get()).toMatchObject({homeLook: 'big', crossfadeSec: 12});
  expect(document.querySelector('[data-look]')!.getAttribute('data-look')).toBe('big');
});
