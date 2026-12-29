import {fireEvent, screen} from '@testing-library/react';
import {expect, test} from 'vitest';
import {ServerError} from '../src/shared';
import {fakeApp} from './fakeApp';
import {fakeServer, songs} from './fakes';
import {app, click, show} from './screen';

test('event: blackout button follows the blackout key', async () => {
  show(await fakeApp()); click('Psychedelic DJ');
  click('Blackout');
  expect(app.view.get().black).toBe(true);
  expect(screen.getByRole('button', {name: 'Blackout'}).getAttribute('aria-pressed')).toBe('true');
});
test('event: saving shows the count and names what failed', async () => {
  const a = await fakeApp();
  a.saveForEvent = async (_p, on) => {
    on({done: 2, total: 3, failed: 1});
    return {id: 'srv1/pl1', serverId: 'srv1', name: 'Party', songs, failed: [{title: 'Song 2', reason: 'The server answered 500.'}], savedAt: 1};
  };
  show(a); click('Psychedelic DJ');
  click('Get ready');
  fireEvent.click(await screen.findByRole('button', {name: 'Save Party'}));
  await screen.findByText('Saved for tonight: 2 of 3');
  await screen.findByText('Song 2: The server answered 500.');
});
test('event: a saved playlist plays with the server gone, and never just ends', async () => {
  const down = async () => { throw new ServerError('unreachable', 'Could not reach your music server.'); };
  const a = await fakeApp({server: fakeServer({playlists: down, playlist: down})});
  a.saver.list = async () => [{id: 'srv1/pl1', serverId: 'srv1', name: 'Party', songs, failed: [], savedAt: 1}];
  show(a); click('Psychedelic DJ');
  click('Get ready');
  fireEvent.click(await screen.findByRole('button', {name: 'Play Party'}));
  expect(app.player.getState()).toMatchObject({moreLikeThis: true});
  expect(app.player.getState().queue).toHaveLength(3);
});
