// @vitest-environment node
import {IDBFactory} from 'fake-indexeddb';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {PROFILE_KEY, createApp, type App} from '../src/app/app';
import {openBlobs} from '../src/store/blobs';
import {createSilentEngine} from '../src/sound/silentEngine';
import type {EngineItem, MusicServer} from '../src/shared';
import {fakeKv, fakeServer, profile, song, songs} from './fakes';
import {fakeApp} from './fakeApp';

const soundOk = async (): Promise<Response> =>
  new Response('sound', {headers: {'content-type': 'audio/mpeg'}});

let app: App | null = null;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  app?.player.stop();
  app = null;
});

test('a failed refill leaves the login alone', async () => {
  vi.stubGlobal('fetch', soundOk);
  const blobs = await openBlobs();
  // Every read fails: the refill cannot know what is saved.
  const broken = {
    ...blobs,
    keys: () => Promise.reject(new Error('no keys')),
    all: () => Promise.reject(new Error('no keys')),
  };
  const kv = fakeKv({[PROFILE_KEY]: JSON.stringify(profile)});
  app = await createApp({
    kv,
    servers: {open: () => fakeServer()} as never,
    engine: createSilentEngine(() => true),
    access: {request: async () => true},
    blobs: broken,
  });
  // The login stays, and a failed refill fails nothing else.
  expect(app.view.get().server).not.toBeNull();
  expect(kv.getItem(PROFILE_KEY)).not.toBeNull();
  await app.signedIn(profile);
  expect(app.view.get().server).not.toBeNull();
  const saved = await app.saveForEvent({id: 'pl1', name: 'Party', editable: true}, () => {});
  expect(saved.songs).toHaveLength(songs.length);
});

test('a cover that failed to download is not marked as saved', async () => {
  vi.stubGlobal('fetch', async (input: unknown) =>
    String(input).includes('/art/') ? new Response('nope', {status: 404}) : soundOk());
  app = await fakeApp();
  const saved = await app.saveForEvent({id: 'pl1', name: 'Party', editable: true}, () => {});
  // The sound is saved, so the song gets a saved: address...
  expect(saved.songs).toHaveLength(songs.length);
  expect(app.view.get().server!.stream(song(1), () => true).url).toBe('saved:srv1/s1');
  // ...but a cover that never arrived must not get a saved-art: address.
  expect(app.view.get().server!.artUrl('art1', 800)).toBe('http://music.test/art/art1/800');
});

test('a save finishing after a server change leaves the new sets alone', async () => {
  vi.stubGlobal('fetch', soundOk);
  let current: MusicServer = fakeServer();
  app = await createApp({
    kv: fakeKv(),
    servers: {open: () => current} as never,
    engine: createSilentEngine(() => true),
    access: {request: async () => true},
    blobs: await openBlobs(),
  });
  await app.signedIn(profile);
  const saving = app.saveForEvent({id: 'pl1', name: 'Party', editable: true}, () => {});
  // The server changes while the save is still running.
  current = fakeServer({profile: {...profile, id: 'srv2'}});
  await app.signedIn({...profile, id: 'srv2'});
  await saving;
  // The old save must not fill the new server's sets.
  expect([...app.saved().songs]).toEqual([]);
  expect(app.view.get().server!.stream(song(1), () => true).url).toBe('http://music.test/s1');
});

test('removing a save clears the saved addresses', async () => {
  vi.stubGlobal('fetch', soundOk);
  app = await fakeApp();
  await app.saveForEvent({id: 'pl1', name: 'Party', editable: true}, () => {});
  expect(app.view.get().server!.stream(song(1), () => true).url).toBe('saved:srv1/s1');
  await app.saver.remove('srv1/pl1');
  expect(app.view.get().server!.stream(song(1), () => true).url).toBe('http://music.test/s1');
});

test('songs already in the queue get their new addresses after a save or a remove', async () => {
  vi.stubGlobal('fetch', soundOk);
  const seen: EngineItem[][] = [];
  const base = createSilentEngine(() => true);
  const engine = {
    ...base,
    load(items: EngineItem[], index: number, positionMs: number, play: boolean): void {
      seen.push(items);
      base.load(items, index, positionMs, play);
    },
    update(items: EngineItem[]): void {
      seen.push(items);
      base.update(items);
    },
  };
  app = await createApp({
    kv: fakeKv(),
    servers: {open: () => fakeServer()} as never,
    engine,
    access: {request: async () => true},
    blobs: await openBlobs(),
  });
  await app.signedIn(profile);
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  expect(seen.length).toBeGreaterThan(0);
  await app.saveForEvent({id: 'pl1', name: 'Party', editable: true}, () => {});
  // The controller settles the queue on its next tick; then it must point here.
  await vi.waitFor(() => {
    expect(seen[seen.length - 1].map((it) => it.url)).toEqual([
      'saved:srv1/s1',
      'saved:srv1/s2',
      'saved:srv1/s3',
    ]);
  }, {timeout: 3000});
  await app.saver.remove('srv1/pl1');
  await vi.waitFor(() => {
    expect(seen[seen.length - 1].map((it) => it.url)).toEqual([
      'http://music.test/s1',
      'http://music.test/s2',
      'http://music.test/s3',
    ]);
  }, {timeout: 3000});
});