// @vitest-environment node
import {IDBFactory} from 'fake-indexeddb';
import {beforeEach, expect, test, vi} from 'vitest';
import {openBlobs, type Blobs} from '../src/store/blobs';
import {createEventSaver, FULL} from '../src/store/eventSaver';
import {fakeServer, song, songs} from './fakes';

const list = {id: 'pl1', name: 'Party', editable: true};
const ok = (type = 'audio/mpeg') => new Response('sound', {headers: {'content-type': type}});
let blobs: Blobs;
beforeEach(async () => { vi.stubGlobal('indexedDB', new IDBFactory()); blobs = await openBlobs(); });
const saver = (get: (url: string) => Promise<Response>, b = blobs) => createEventSaver(b, () => true, get as typeof fetch);

test('a full disk keeps songs that are already saved', async () => {
  const get = vi.fn(async (_url: string) => ok());
  await saver(get).save(fakeServer(), list, songs.slice(1), () => {});
  get.mockClear();
  const full = {...blobs, put: async (t: string, id: string, v: unknown) => {
    if (t === 'songs') throw new DOMException('full', 'QuotaExceededError');
    await blobs.put(t as 'art', id, v);
  }};
  const saved = await saver(get, full).save(fakeServer(), list, songs, () => {});
  expect(saved.songs.map((s) => s.id)).toEqual(['s2', 's3']);
  expect(saved.failed).toEqual([{title: 'Song 1', reason: FULL}]);
  expect(get).toHaveBeenCalledTimes(1);
});

test('removing a playlist keeps songs and covers no playlist owns', async () => {
  const s = saver(async () => ok());
  await s.save(fakeServer(), list, [song(1)], () => {});
  await blobs.put('songs', 'srv1/orphan', new Blob(['x']));
  await blobs.put('art', 'srv1/orphanart', new Blob(['x']));
  await s.remove('srv1/pl1');
  expect(await blobs.keys('songs')).toEqual(['srv1/orphan']);
  expect(await blobs.keys('art')).toEqual(['srv1/orphanart']);
});

test('a missing cover is fetched again for an already saved song', async () => {
  const get = vi.fn(async (_url: string) => ok());
  const s = saver(get);
  await s.save(fakeServer(), list, [song(1)], () => {});
  expect(await blobs.keys('art')).toEqual(['srv1/art1']);
  await blobs.remove('art', 'srv1/art1');
  get.mockClear();
  await s.save(fakeServer(), list, [song(1)], () => {});
  expect(get.mock.calls.map(([u]) => u)).toEqual(['http://music.test/art/art1/800']);
});