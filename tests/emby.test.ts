import {afterEach, expect, test, vi} from 'vitest';
import {servers} from '../src/shared';
import type {ServerProfile} from '../src/shared';

afterEach(() => vi.unstubAllGlobals());

const profile: ServerProfile = {
  id: 'one',
  kind: 'emby',
  product: 'Emby',
  baseUrl: 'http://music.test',
  userId: 'u1',
  userName: 'sam',
  deviceId: 'd1',
  secret: {type: 'token', token: 't'},
  extensions: [],
};

/** Answers the way Emby 4.10 was seen to. */
function emby() {
  const items = (...Items: object[]) => ({Items, TotalRecordCount: Items.length});
  const mix = {Id: 'p1', Name: 'Mix', Type: 'Playlist', CanDelete: false, ChildCount: 1};
  const album = {Id: 'a1', Name: 'Shine', Type: 'MusicAlbum'};
  const song = {Id: 's1', Name: 'One', Type: 'Audio', PlaylistItemId: '1'};
  vi.stubGlobal('fetch', async (address: string) => {
    const {pathname, searchParams: q} = new URL(address);
    const reply = () => {
      if (pathname === '/Users/u1/Items/a1') return album;
      if (pathname === '/Users/u1/Items/p1') return mix;
      if (pathname === '/Playlists/p1/Items') return items(song);
      if (q.get('IncludeItemTypes') === 'Playlist')
        return q.has('MediaTypes') ? items({Id: 'f1', Name: 'Folder', Type: 'Folder'}) : items(mix);
      if (q.get('ParentId') === 'a1') return items(song);
      return items();
    };
    return new Response(JSON.stringify(reply()), {headers: {'content-type': 'application/json'}});
  });
  return servers.open(profile);
}

test('an Emby album opens', async () => {
  const {album, songs} = await emby().album('a1');
  expect(album.name).toBe('Shine');
  expect(songs.map((song) => song.id)).toEqual(['s1']);
});

test('Emby playlists are playlists, not folders, and can be changed', async () => {
  const server = emby();
  expect((await server.playlists()).map((one) => [one.name, one.editable])).toEqual([['Mix', true]]);
  expect((await server.playlist('p1')).playlist).toMatchObject({name: 'Mix', editable: true, songCount: 1});
});

test('a converted song from Emby does not name the device, which Emby refuses', async () => {
  const [song] = (await emby().album('a1')).songs;
  const {searchParams} = new URL(emby().stream(song, () => false).url);
  expect(searchParams.get('AudioCodec')).toBe('mp3');
  expect(searchParams.has('DeviceId')).toBe(false);
});
