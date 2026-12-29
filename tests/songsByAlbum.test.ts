import {afterEach, expect, test, vi} from 'vitest';
import {servers} from '../src/shared';
import type {ServerProfile} from '../src/shared';

afterEach(() => vi.unstubAllGlobals());

const profile: ServerProfile = {
  id: 'one',
  kind: 'subsonic',
  product: 'Airsonic',
  baseUrl: 'http://music.test',
  userName: 'sam',
  deviceId: 'd1',
  secret: {type: 'saltToken', salt: 's', token: 't'},
  extensions: [],
};

const ALBUMS = 25;
const PER_ALBUM = 4;

/** Like Airsonic: search finds nothing without words, but the albums are all there. */
function airsonic(albums = ALBUMS) {
  const asked: string[] = [];
  let broken = '';
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    const call = url.pathname.split('/').pop()?.replace('.view', '') ?? '';
    const id = url.searchParams.get('id') ?? '';
    asked.push(call);
    if (broken && broken === id) throw new TypeError('Failed to fetch');
    const offset = Number(url.searchParams.get('offset'));
    const all = Array.from({length: albums}, (_, i) => ({id: `a${i}`, name: `Album ${i}`}));
    const reply: Record<string, unknown> = {
      search3: {searchResult3: {}},
      getAlbumList2: {albumList2: {album: all.slice(offset, offset + Number(url.searchParams.get('size')))}},
      getAlbum: {
        album: {id, name: id, song: Array.from({length: PER_ALBUM}, (_, i) => ({id: `${id}-${i}`, title: `Song ${i}`, duration: 60}))},
      },
    };
    const body = {'subsonic-response': {status: 'ok', version: '1.15.0', ...(reply[call] as object)}};
    return new Response(JSON.stringify(body), {headers: {'content-type': 'application/json'}});
  });
  return {asked, breakAlbum: (id: string) => (broken = id)};
}

test('a server that cannot list every song is read album by album', async () => {
  const {asked} = airsonic();
  const server = servers.open(profile);
  const first = await server.songs({offset: 0, limit: 30});
  expect(first.items).toHaveLength(30);
  expect(first.hasMore).toBe(true);
  // Only the albums it needs, not the whole library.
  expect(asked.filter((one) => one === 'getAlbum').length).toBeLessThan(ALBUMS);

  const ids = first.items.map((one) => one.id);
  for (let more = true; more; ) {
    const page = await server.songs({offset: ids.length, limit: 30});
    ids.push(...page.items.map((one) => one.id));
    more = page.hasMore;
  }
  expect(ids).toHaveLength(ALBUMS * PER_ALBUM);
  expect(new Set(ids).size).toBe(ALBUMS * PER_ALBUM);
  expect(ids[0]).toBe('a0-0');
  expect(ids.at(-1)).toBe('a24-3');
});

test('a lost connection part way loses no songs', async () => {
  const {breakAlbum} = airsonic();
  const server = servers.open(profile);
  await server.songs({offset: 0, limit: 30});
  breakAlbum('a15');
  await expect(server.songs({offset: 30, limit: 60})).rejects.toThrow();
  breakAlbum('');
  const again = await server.songs({offset: 30, limit: 60});
  expect(again.items.map((one) => one.id)[0]).toBe('a7-2');
  expect(again.items).toHaveLength(60);
});

test('two askers at once get the same songs', async () => {
  airsonic();
  const server = servers.open(profile);
  const [one, two] = await Promise.all([server.songs({offset: 0, limit: 1}), server.songs({offset: 0, limit: 30})]);
  expect(one.items[0].id).toBe('a0-0');
  expect(new Set(two.items.map((song) => song.id)).size).toBe(30);
});

test('an empty library stays empty', async () => {
  airsonic(0);
  expect(await servers.open(profile).songs({offset: 0, limit: 30})).toEqual({items: [], hasMore: false});
});
