import {fireEvent, screen} from '@testing-library/react';
import {beforeEach, expect, test} from 'vitest';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {app, click, show} from './screen';

const titles = () => app.player.getState().queue.map((one) => one.song.title);
const row = (name: string) => screen.findByRole('button', {name});

beforeEach(async () => {
  show(await fakeApp());
  // Otherwise similar songs join the queue by themselves.
  app.settings.set({whenQueueEnds: 'stop'});
  app.player.play([songs[0]], {context: {type: 'songs', name: 'x'}});
  click('Albums');
  fireEvent.click(await row('First Album'));
});

test('one click never stops the music, and says what to do', async () => {
  fireEvent.click(await row('Song 2'), {detail: 1});
  expect(titles()).toEqual(['Song 1']);
  await screen.findByText(/Double-click to play/);
});

test('a double-click plays it now', async () => {
  const song = await row('Song 2');
  fireEvent.click(song, {detail: 1});
  fireEvent.click(song, {detail: 2});
  expect(app.player.getState()).toMatchObject({index: 1, context: {type: 'album'}});
});

test('with nothing playing one click plays, and a second does not start it over', async () => {
  app.player.stop();
  const song = await row('Song 2');
  fireEvent.click(song, {detail: 1});
  const {queue} = app.player.getState();
  expect(queue).toHaveLength(3);
  fireEvent.click(song, {detail: 2});
  expect(app.player.getState().queue).toBe(queue);
});

test('each song and the whole album have an Add to queue button', async () => {
  fireEvent.click(await row('Add to queue: Song 3'));
  expect(titles()).toEqual(['Song 1', 'Song 3']);
  await screen.findByText('Song 3 was added to the queue.');
  click('Add to queue');
  expect(titles()).toEqual(['Song 1', 'Song 3', 'Song 1', 'Song 2', 'Song 3']);
});

test('Enter or a controller opens the choices, with Play now among them', async () => {
  fireEvent.click(await row('Song 2'), {detail: 0});
  expect(titles()).toEqual(['Song 1']);
  fireEvent.click(await screen.findByRole('menuitem', {name: 'Play now'}));
  expect(app.player.getState()).toMatchObject({index: 1, context: {type: 'album'}});
});
