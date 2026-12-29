import {afterEach, expect, test, vi} from 'vitest';
import {servers} from '../src/shared';
import type {ServerProfile} from '../src/shared';

afterEach(() => vi.unstubAllGlobals());

const profile: ServerProfile = {
  id: 'one',
  kind: 'subsonic',
  product: 'Gonic',
  baseUrl: 'http://music.test',
  userName: 'sam',
  deviceId: 'd1',
  secret: {type: 'saltToken', salt: 's', token: 't'},
  extensions: [],
};

async function limitFor(bitRate: number | undefined): Promise<string | null> {
  const song = {id: 's1', title: 'One', suffix: 'wma', contentType: 'audio/x-ms-wma', duration: 60, bitRate};
  const body = {'subsonic-response': {status: 'ok', version: '1.16.1', searchResult3: {song: [song]}, randomSongs: {song: [song]}}};
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), {headers: {'content-type': 'application/json'}}));
  const server = servers.open(profile);
  const {items} = await server.songs({random: true, offset: 0, limit: 1});
  return new URL(server.stream(items[0], () => false).url).searchParams.get('maxBitRate');
}

test('a converted song is asked for just below its own rate, or some servers send the file as it is', async () => {
  expect(await limitFor(192)).toBe('191');
  expect(await limitFor(900)).toBe('320');
  expect(await limitFor(undefined)).toBe('320');
});
