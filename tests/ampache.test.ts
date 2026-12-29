import {afterEach, expect, test, vi} from 'vitest';
import {servers} from '../src/shared';
import type {ServerProfile, Song} from '../src/shared';

afterEach(() => vi.unstubAllGlobals());

const profile: ServerProfile = {
  id: 'one',
  kind: 'subsonic',
  product: 'Ampache',
  baseUrl: 'http://music.test',
  userName: 'sam',
  deviceId: 'd1',
  secret: {type: 'apiKey', key: 'k'},
  extensions: [],
};

async function editable(product: string): Promise<Record<string, boolean>> {
  const playlist = [
    {id: 'pl-1', name: 'Mine', owner: 'sam', readonly: true},
    {id: 'pl-2', name: 'Theirs', owner: 'kim', readonly: false},
    {id: 'sp-1', name: 'Smart', owner: 'sam', readonly: false},
  ];
  const body = {'subsonic-response': {status: 'ok', version: '1.16.1', playlists: {playlist}}};
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), {headers: {'content-type': 'application/json'}}));
  const found = await servers.open({...profile, product}).playlists();
  return Object.fromEntries(found.map((one) => [one.name, one.editable]));
}

test('Ampache says read-only the wrong way round, so the owner decides', async () => {
  expect(await editable('Ampache')).toEqual({Mine: true, Theirs: false, Smart: false});
});

test('other servers are believed', async () => {
  expect((await editable('Navidrome')).Mine).toBe(false);
});

const songs = ['a', 'b'].map((id) => ({id, title: id}));

/** What is sent for each change, for a playlist that holds a and b. */
async function sentFor(product: string, seen: boolean | undefined, change: (on: ReturnType<typeof servers.open>, song: Song) => Promise<unknown>): Promise<string[]> {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (address: string | URL | Request, init?: RequestInit) => {
    const url = new URL(address instanceof Request ? address.url : String(address));
    const all = new URLSearchParams([...url.searchParams, ...new URLSearchParams(init?.body ? String(init.body) : '')]);
    const method = url.pathname.split('/').pop()!.replace('.view', '');
    const told = ['songIdToAdd', 'songIndexToRemove', 'songId', 'name', 'public'].flatMap((key) => all.getAll(key).map((value) => `${key}=${value}`));
    if (method !== 'getPlaylist') sent.push([method, ...told].join(' '));
    const playlist = {id: 'pl-1', name: 'Mine', owner: 'sam', entry: songs, ...(seen === undefined ? {} : {public: seen})};
    const body = {'subsonic-response': {status: 'ok', version: '1.16.1', playlist}};
    return new Response(JSON.stringify(body), {headers: {'content-type': 'application/json'}});
  });
  const client = servers.open({...profile, product});
  const {songs: inside} = await client.playlist('pl-1');
  await change(client, inside[0]);
  return sent;
}

test('Ampache takes a plain 0 for nothing sent, so the first row is written another way', async () => {
  expect(await sentFor('Ampache', undefined, (on, song) => on.removeFromPlaylist('pl-1', song, 0))).toEqual(['updatePlaylist songIndexToRemove=00']);
  expect(await sentFor('Ampache', undefined, (on, song) => on.removeFromPlaylist('pl-1', {...song, id: 'b'}, 1))).toEqual(['updatePlaylist songIndexToRemove=1']);
});

test.each([true, false])('Ampache forgets who may see a playlist on every edit, so it is told again (public: %s)', async (seen) => {
  expect(await sentFor('Ampache', seen, (on) => on.addToPlaylist('pl-1', ['c']))).toEqual([`updatePlaylist songIdToAdd=c public=${seen}`]);
  expect(await sentFor('Ampache', seen, (on, song) => on.removeFromPlaylist('pl-1', song, 0))).toEqual([`updatePlaylist songIndexToRemove=00 public=${seen}`]);
  expect(await sentFor('Ampache', seen, (on) => on.renamePlaylist!('pl-1', 'New'))).toEqual([`updatePlaylist name=New public=${seen}`]);
  expect(await sentFor('Ampache', seen, (on, song) => on.movePlaylistSong('pl-1', song, 0, 1))).toEqual([
    'createPlaylist songId=b songId=a',
    `updatePlaylist public=${seen}`,
  ]);
});

test('other servers are sent only the change', async () => {
  expect(await sentFor('Navidrome', true, (on) => on.addToPlaylist('pl-1', ['c']))).toEqual(['updatePlaylist songIdToAdd=c']);
  expect(await sentFor('Navidrome', true, (on, song) => on.removeFromPlaylist('pl-1', song, 0))).toEqual(['updatePlaylist songIndexToRemove=0']);
  expect(await sentFor('Navidrome', true, (on) => on.renamePlaylist!('pl-1', 'New'))).toEqual(['updatePlaylist name=New']);
  expect(await sentFor('Navidrome', true, (on, song) => on.movePlaylistSong('pl-1', song, 0, 1))).toEqual(['createPlaylist songId=b songId=a']);
});
