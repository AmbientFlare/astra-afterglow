// @vitest-environment node
import {expect, test, vi} from 'vitest';
import {fakeApp} from './fakeApp';
import {song, songs} from './fakes';

test('a playlist saved for the event plays from this computer straight away', async () => {
  vi.stubGlobal('fetch', async () => new Response('sound', {headers: {'content-type': 'audio/mpeg'}}));
  const app = await fakeApp();
  const saved = await app.saveForEvent({id: 'pl1', name: 'Party', editable: true}, () => {});
  expect(saved.songs).toHaveLength(songs.length);
  expect(app.view.get().server!.stream(song(1), () => true).url).toBe('saved:srv1/s1');
  expect((await app.saver.list('srv1')).map((p) => p.name)).toEqual(['Party']);
});
