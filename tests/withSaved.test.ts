import {expect, test} from 'vitest';
import {withSaved} from '../src/servers/withSaved';
import {fakeServer, profile, song} from './fakes';

const server = withSaved(fakeServer(), {song: (id) => id === 'srv1/s1', art: (id) => id === 'srv1/art1'});
test('saved songs and covers come from this computer, the rest from the server', () => {
  expect(server.stream(song(1), () => true).url).toBe('saved:srv1/s1');
  expect(server.stream(song(2), () => true).url).toBe('http://music.test/s2');
  expect(server.artUrl('art1', 400)).toBe('saved-art:srv1/art1');
  expect(server.artUrl('art2', 400)).toBe('http://music.test/art/art2/400');
});
test('everything else is passed through', async () => {
  expect(server.profile).toBe(profile);
  expect((await server.playlists())[0].name).toBe('Party');
});
