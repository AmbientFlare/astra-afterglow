import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createFinder, feelGap, type Feel, type Pick} from '../src/app/endless';
import {createSettings, SETTINGS_KEY} from '../src/store/settings';
import {firstPart} from '../src/sound/feel';
import {fakeApp} from './fakeApp';
import {fakeKv, fakeServer, song, songs} from './fakes';

const other = (n: number, more = {}) => song(n, {artist: `Artist ${n}`, ...more});
const context = {type: 'playlist' as const, id: 'pl1', name: 'Party'};
const down = async (): Promise<never> => { throw new Error('gone'); };
const ids = (app: Awaited<ReturnType<typeof fakeApp>>) => app.player.getState().queue.map((e) => e.song.id);

/** Time for the search, and for the look twice a second. */
const wait = (ms = 700) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => void vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']}));
afterEach(() => void vi.useRealTimers());

async function start(server: Parameters<typeof fakeServer>[0], list = songs) {
  const app = await fakeApp({server: fakeServer(server)});
  // No mix, so the times are the song's own.
  app.settings.set({crossfadeSec: 0, mixStyle: 'set'});
  app.player.play(list, {context, startIndex: list.length - 1});
  await wait();
  return app;
}

test('one similar song joins, only when 40 seconds are left', async () => {
  const similar = vi.fn(async () => [other(1), other(10), other(11)]);
  const app = await start({similar});
  expect(similar).toHaveBeenCalledWith(expect.objectContaining({id: 's3'}), 60);
  await wait(150_000);
  expect(ids(app)).toHaveLength(3);
  await wait(10_000);
  expect(ids(app)).toEqual(['s1', 's2', 's3', 's10']);
  await wait(20_000);
  expect(ids(app)).toHaveLength(4);
});

test('skipping into the last 40 seconds adds one song at once', async () => {
  const app = await start({similar: async () => [other(10), other(11)]});
  app.player.seek(170_000);
  await wait();
  expect(ids(app)).toEqual(['s1', 's2', 's3', 's10']);
});

test('songs the person adds take its place, unless it is about to start', async () => {
  const app = await start({similar: async () => [other(10), other(11)]});
  app.player.seek(170_000);
  await wait();
  app.addToQueue([other(40)]);
  expect(ids(app)).toEqual(['s1', 's2', 's3', 's40']);
  app.player.next();
  await wait(3000);
  app.player.seek(195_000);
  await wait();
  app.addToQueue([other(41)]);
  expect(ids(app).slice(3)).toEqual(['s40', 's11', 's41']);
});

test('a removed song is not picked again', async () => {
  const app = await start({similar: async () => [other(10), other(11)]});
  app.player.seek(170_000);
  await wait();
  app.player.removeFromQueue(app.player.getState().queue[3].key);
  await wait();
  expect(ids(app)).toEqual(['s1', 's2', 's3', 's11']);
});

test('without similar songs it takes the genre, then anything', async () => {
  const asked = vi.fn(async (q: {genre?: unknown}) => ({items: q.genre ? [] : [other(20)], hasMore: false}));
  const app = await start({songs: asked}, [song(1, {genre: 'rock'})]);
  app.player.next();
  await wait();
  expect(ids(app)).toEqual(['s1', 's20']);
  expect(asked.mock.calls[0][0]).toMatchObject({genre: {id: 'g1'}});
});

test('when a genre is all one artist, a related genre joins in', async () => {
  const mine = {genre: 'Celtic Punk', artist: 'The Testers'};
  const app = await start({
    genres: async () => ['Celtic Punk', 'Pop Punk', 'Jazz'].map((name) => ({id: name, name})),
    songs: async (q) => ({items: q.genre?.id === 'Pop Punk' ? [other(50)] : q.genre?.id === 'Celtic Punk' ? [song(4, mine), song(5, mine)] : [other(99)], hasMore: false}),
  }, [song(1, mine)]);
  app.player.next();
  await wait();
  expect(ids(app)).toEqual(['s1', 's50']);
});

test('when everything was heard, an old song comes round and nothing is said', async () => {
  const app = await start({});
  app.player.next();
  await wait(4000);
  expect(ids(app)).toHaveLength(4);
  expect(app.player.getState()).toMatchObject({index: 3, phase: 'playing'});
  expect(app.view.get().notice).toBe('');
});

test('with the server gone or silent, Next past the end still plays', async () => {
  for (const gone of [down, () => new Promise<never>(() => undefined)]) {
    const app = await start({similar: gone, songs: gone}, [songs[0]]);
    app.player.next();
    await wait(4000);
    expect(app.player.getState()).toMatchObject({index: 1, phase: 'playing'});
    app.player.stop();
  }
});

test('without the server it uses the songs saved on this computer', async () => {
  const found: Pick[] = [];
  const finder = createFinder({server: fakeServer({similar: down, songs: down}), saved: async () => [songs[0], other(30)]});
  await finder.find([songs[0]], (pick) => found.push(pick), new AbortController().signal);
  expect(found.map((pick) => pick.song.id)).toEqual(['s30', 's30']);
});

test('choosing Stop still stops', async () => {
  const app = await fakeApp({server: fakeServer({similar: async () => [other(10)]})});
  app.settings.set({whenQueueEnds: 'stop'});
  app.player.play(songs, {context});
  await wait(190_000);
  expect(app.player.getState()).toMatchObject({repeat: 'off', moreLikeThis: false});
  expect(ids(app)).toHaveLength(3);
});

test('the same speed and loudness win', async () => {
  const feels: Record<string, Feel> = {
    s1: {everyMs: 500, loud: 0.2}, s10: {everyMs: 640, loud: 0.2}, s11: {everyMs: 1000, loud: 0.2}, s12: {everyMs: 505, loud: 0.02},
  };
  const finder = createFinder({
    server: fakeServer({similar: async () => [other(13), other(10), other(12), other(11)]}), saved: async () => [],
    feel: async (s) => { if (!feels[s.id]) throw new Error('no'); return feels[s.id]; },
  });
  const found: string[] = [];
  await finder.find([songs[0]], (pick) => found.push(`${pick.how} ${pick.song.id}`), new AbortController().signal);
  expect(found).toEqual(['any s1', 'good s13', 'best s11']);
  expect(feelGap(feels.s1, feels.s11)).toBe(0);
});

test('only the first part of a song is fetched', async () => {
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({pull(c) { sent++; c.enqueue(new Uint8Array(100)); }});
  expect((await firstPart(new Response(body), 250)).byteLength).toBe(300);
  expect(sent).toBeLessThan(6);
});

test('an old standard choice of repeat becomes similar songs; a real choice stays', () => {
  const kv = fakeKv({[SETTINGS_KEY]: JSON.stringify({whenQueueEnds: 'repeat', volume: 0.5})});
  const s = createSettings(kv);
  expect(s.get()).toMatchObject({whenQueueEnds: 'similar', volume: 0.5});
  s.set({whenQueueEnds: 'repeat'});
  expect(createSettings(kv).get().whenQueueEnds).toBe('repeat');
});

test('with only a few songs left to play, they take turns', async () => {
  const finder = createFinder({server: fakeServer({similar: down, genres: down, songs: down}), saved: async () => []});
  const queue = [...songs];
  for (let i = 0; i < 3; i++) {
    let next = queue[0];
    await finder.find(queue, (pick) => { next = pick.song; }, new AbortController().signal);
    queue.push(next);
  }
  expect(queue.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's1', 's2', 's3']);
});
