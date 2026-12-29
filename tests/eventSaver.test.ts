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

test('saves songs and covers, and counts as it goes', async () => {
  const seen: number[] = [];
  const saved = await saver(async () => ok()).save(fakeServer(), list, songs, (p) => seen.push(p.done));
  expect(saved).toMatchObject({id: 'srv1/pl1', name: 'Party', failed: []});
  expect(seen).toEqual([1, 2, 3]);
  expect((await blobs.keys('songs')).sort()).toEqual(['srv1/s1', 'srv1/s2', 'srv1/s3']);
  expect(await blobs.keys('art')).toEqual(['srv1/art1']);
});
test('tries twice, then names the song that failed and carries on', async () => {
  const get = vi.fn(async (url: string) => (url.endsWith('/s2') ? new Response('', {status: 500}) : ok()));
  const saved = await saver(get).save(fakeServer(), list, songs, () => {});
  expect(saved.failed).toEqual([{title: 'Song 2', reason: 'The server answered 500.'}]);
  expect(get.mock.calls.filter(([u]) => u.endsWith('/s2'))).toHaveLength(2);
});
test('an error page is never saved as a song', async () => {
  const saved = await saver(async () => ok('application/json; charset=utf-8')).save(fakeServer(), list, [song(1)], () => {});
  expect(saved.failed).toHaveLength(1);
  expect(await blobs.keys('songs')).toEqual([]);
});
test('saving again fetches only what is missing', async () => {
  await saver(async () => ok()).save(fakeServer(), list, songs.slice(0, 2), () => {});
  const get = vi.fn(async (_url: string) => ok());
  await saver(get).save(fakeServer(), list, songs, () => {});
  expect(get.mock.calls.map(([u]) => u)).toEqual(['http://music.test/s3']);
});
test('a full disk stops the downloads and says so', async () => {
  const get = vi.fn(async (_url: string) => ok());
  const full = {...blobs, put: async (t: string, id: string, v: unknown) => {
    if (t === 'songs') throw new DOMException('full', 'QuotaExceededError');
    await blobs.put(t as 'art', id, v);
  }};
  const saved = await saver(get, full).save(fakeServer(), list, songs, () => {});
  expect(saved.failed.map((f) => f.reason)).toEqual([FULL, FULL, FULL]);
  expect(get).toHaveBeenCalledTimes(1);
});
test('removing a playlist keeps songs another saved playlist needs', async () => {
  const s = saver(async () => ok());
  await s.save(fakeServer(), list, songs, () => {});
  await s.save(fakeServer(), {...list, id: 'pl2'}, [songs[0]], () => {});
  await s.remove('srv1/pl1');
  expect((await s.list('srv1')).map((p) => p.id)).toEqual(['srv1/pl2']);
  expect(await blobs.keys('songs')).toEqual(['srv1/s1']);
  expect(await blobs.keys('art')).toEqual(['srv1/art1']);
});
