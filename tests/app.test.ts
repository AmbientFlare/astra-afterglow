import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createApp, PROFILE_KEY, type App} from '../src/app/app';
import {applyQueueEnd, runCommand, SCRUB_MS} from '../src/app/run';
import {createSilentEngine} from '../src/sound/silentEngine';
import {openBlobs} from '../src/store/blobs';
import type {CommandName} from '../src/contracts';
import {fakeApp} from './fakeApp';
import {fakeKv, fakeServer, profile, songs} from './fakes';

let app: App;
const hands = {choose: vi.fn(), move: vi.fn(), fullscreen: vi.fn()};
const run = (name: CommandName, index?: number) => runCommand(app, {name, index}, hands);
beforeEach(async () => { app = await fakeApp(); });
afterEach(() => app.player.stop());

test('visuals wrap around, light does not', () => {
  run('visualPrev'); expect(app.settings.get().visual).toBe('vinyl');
  run('visualNext'); expect(app.settings.get().visual).toBe('kaleidoscope');
  run('pickVisual', 6); expect(app.settings.get().visual).toBe('equalizer');
  run('lightUp'); run('lightUp'); expect(app.settings.get().light).toBe('bright');
  run('lightDown'); run('lightDown'); run('lightDown'); expect(app.settings.get().light).toBe('dim');
});
test('blackout flips the show and leaves the music alone', () => {
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  const {phase} = app.player.getState();
  run('blackout'); expect(app.view.get().black).toBe(true);
  expect(app.player.getState().phase).toBe(phase);
  run('blackout'); expect(app.view.get().black).toBe(false);
});
test('back closes the menu first, then goes back, and stops at the first screen', () => {
  app.go({name: 'albums'}); run('songOptions');
  expect(app.view.get().menu).toBe('song');
  run('back'); expect(app.view.get()).toMatchObject({menu: null}); expect(app.view.get().stack).toHaveLength(2);
  run('back'); run('back'); expect(app.view.get().stack).toEqual([{name: 'home'}]);
});
test('song buttons work the player', () => {
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  run('songNext'); expect(app.player.getState().index).toBe(1);
  run('scrubForward'); expect(app.player.position().positionMs).toBeGreaterThanOrEqual(SCRUB_MS);
  run('toggle'); expect(app.player.getState().phase).toBe('paused');
});
test('the screen does choosing, moving and full screen', () => {
  run('choose'); run('focusLeft'); run('fullscreen');
  expect(hands.choose).toHaveBeenCalledOnce();
  expect(hands.move).toHaveBeenCalledWith('left');
  expect(hands.fullscreen).toHaveBeenCalledOnce();
});
test('when the queue ends', () => {
  applyQueueEnd(app.player, 'repeat'); expect(app.player.getState()).toMatchObject({repeat: 'all', moreLikeThis: false});
  applyQueueEnd(app.player, 'similar'); expect(app.player.getState()).toMatchObject({repeat: 'off', moreLikeThis: true});
  applyQueueEnd(app.player, 'stop'); expect(app.player.getState()).toMatchObject({repeat: 'off', moreLikeThis: false});
});
test('signing out forgets the login', async () => {
  await app.signOut();
  expect(app.view.get().server).toBe(null);
});
test('a restart signs in again and brings back the queue, paused', async () => {
  const kv = fakeKv(), blobs = await openBlobs();
  const start = () => createApp({kv, blobs, engine: createSilentEngine(() => true), access: {request: async () => true},
    servers: {open: () => fakeServer()} as never});
  const one = await start();
  await one.signedIn(profile);
  one.player.play(songs, {context: {type: 'songs', name: 'x'}});
  one.player.next();
  one.player.pause();
  await new Promise((r) => setTimeout(r, 20));
  const two = await start();
  await vi.waitFor(() => expect(two.player.getState()).toMatchObject({phase: 'paused', index: 1}));
  expect(two.player.getState().queue).toHaveLength(3);
  one.player.stop();
});
test('a damaged saved login starts at sign-in instead of failing', async () => {
  const blank = await createApp({kv: fakeKv({[PROFILE_KEY]: '{oops'}), blobs: await openBlobs(), engine: createSilentEngine(() => true),
    access: {request: async () => true}, servers: {open: () => fakeServer()} as never});
  expect(blank.view.get().server).toBe(null);
});
