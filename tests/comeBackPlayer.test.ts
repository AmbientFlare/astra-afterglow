import {afterEach, expect, test, vi} from 'vitest';
import {IDBFactory} from 'fake-indexeddb';
import {createApp} from '../src/app/app';
import {createSilentEngine} from '../src/sound/silentEngine';
import {openBlobs} from '../src/store/blobs';
import type {EngineStatus, Servers} from '../src/shared';
import {fakeKv, fakeServer, profile, songs} from './fakes';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('the real player goes on with the same song after a long outage', async () => {
  vi.useFakeTimers({toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date']});
  vi.stubGlobal('indexedDB', new IDBFactory());
  let up = true;
  const server = fakeServer({
    songs: async () => {
      if (!up) throw new Error('no answer');
      return {items: songs, hasMore: false};
    },
  });
  const real = createSilentEngine(() => true);
  // Like the browser's sound: with the server gone, it reports the song as failed.
  const engine = {
    ...real,
    status: (): EngineStatus => {
      const s = real.status();
      return up || s.key === '' ? s : {...s, state: 'error', error: 'The server is not answering.', failed: []};
    },
  };
  const app = await createApp({
    kv: fakeKv(),
    servers: {open: () => server} as unknown as Servers,
    engine,
    access: {request: async () => true},
    blobs: await openBlobs(),
  });
  await app.signedIn(profile);
  app.player.play([songs[1]], {context: {type: 'songs', name: 'x'}});
  await vi.advanceTimersByTimeAsync(3000);
  expect(app.player.getState().phase).toBe('playing');
  up = false;
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(app.player.getState().phase).not.toBe('playing');
  up = true;
  await vi.advanceTimersByTimeAsync(15_000);
  const {phase, queue, index} = app.player.getState();
  expect(phase).toBe('playing');
  expect(queue[index].song.title).toBe('Song 2');
});
