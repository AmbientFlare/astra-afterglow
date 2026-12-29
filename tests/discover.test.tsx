import {screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createDiscovery} from '../src/app/discover';
import {createSettings, SETTINGS_KEY} from '../src/store/settings';
import type {Discover} from '../src/contracts';
import {fakeApp} from './fakeApp';
import {fakeKv, fakeServer, song} from './fakes';
import {click, show, type} from './screen';

const by = (artist: string, n: number, more = {}) => song(n, {artist, artistId: artist, ...more});
const friends = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'];
const played = async () => ({items: friends.map((artist, i) => ({id: `al${i}`, name: `Album ${i}`, artist})), hasMore: false});
const known = friends.map((artist, i) => by(artist, 10 + i));
const fresh = [by('Newcomer', 30), by('Stranger', 31), by('Nobody', 32), by('Someone', 33)];
const context = {type: 'playlist' as const, id: 'pl1', name: 'Party'};
const store = () => {
  const kv = fakeKv();
  return {getItem: async (k: string) => kv.getItem(k), setItem: async (k: string, v: string) => kv.setItem(k, v), removeItem: async (k: string) => kv.removeItem(k)};
};
const wait = (ms = 700) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => void vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']}));
afterEach(() => void vi.useRealTimers());

async function make(level: Discover) {
  const d = createDiscovery(store(), () => level);
  await d.taste.use('srv1');
  d.open(fakeServer({albums: played}));
  await d.ready();
  return d;
}

test('one in four is new on Mix, every other one on Adventurous, none on Familiar', async () => {
  for (const [level, news] of [['mix', 3], ['adventurous', 6], ['familiar', 0]] as const) {
    const d = await make(level);
    let count = 0;
    for (let i = 0; i < 12; i++) {
      const wants = d.wantsNew();
      if (wants) count += 1;
      d.took(wants ? fresh[0] : known[0]);
    }
    expect([level, count]).toEqual([level, news]);
  }
});

test('two quick skips in a row bring safer songs for a while, and one does not', async () => {
  const d = await make('adventurous');
  d.took(known[0]);
  d.taste.heard(known[1], 5000, 'skipped');
  expect(d.wantsNew()).toBe(true);
  d.taste.heard(known[2], 5000, 'skipped');
  expect(d.wantsNew()).toBe(false);
  for (let i = 0; i < 4; i++) d.took(known[3]);
  expect(d.wantsNew()).toBe(true);
});

test('someone heard here is not new any more, also after a restart', async () => {
  const kept = store();
  const d = createDiscovery(kept, () => 'mix');
  await d.taste.use('srv1');
  d.open(fakeServer({albums: played}));
  await d.ready();
  expect(d.isNew(fresh[0])).toBe(true);
  d.taste.heard(fresh[0], fresh[0].durationMs, 'finished');
  expect(d.isNew(fresh[0])).toBe(false);
  d.taste.flush();
  const again = createDiscovery(kept, () => 'mix');
  await again.taste.use('srv1');
  again.open(fakeServer({albums: played}));
  await again.ready();
  expect(again.isNew(fresh[0])).toBe(false);
  await again.forget();
  expect(again.isNew(fresh[0])).toBe(true);
});

test('with hardly any history, or a server that does not answer, nothing is called new', async () => {
  const d = createDiscovery(store(), () => 'adventurous');
  await d.taste.use('srv1');
  d.open(fakeServer({albums: async () => { throw new Error('gone'); }}));
  await d.ready();
  expect([d.wantsNew(), d.isNew(fresh[0])]).toEqual([false, false]);
});

async function run(level: Discover, similar = [...known, ...fresh]) {
  const app = await fakeApp({server: fakeServer({albums: played, similar: async () => similar})});
  app.settings.set({crossfadeSec: 0, mixStyle: 'set', discover: level});
  app.player.play([by('Ann', 1)], {context});
  await wait();
  for (let i = 0; i < 4; i++) {
    app.player.seek(170_000);
    await wait(1500);
    app.player.seek(199_000);
    await wait(2500);
  }
  return {app, artists: app.player.getState().queue.slice(1).map((e) => e.song.artist)};
}
const isFresh = (artist: string) => fresh.some((s) => s.artist === artist);

test('the songs that are added follow the setting', async () => {
  expect((await run('familiar')).artists.filter(isFresh)).toHaveLength(0);
  const {artists} = await run('adventurous');
  expect(artists.map(isFresh)).toEqual([true, false, true, false]);
});

test('someone new still has to go with the song before: otherwise a known artist plays', async () => {
  const songs = vi.fn(async (q: {genre?: unknown}) => ({items: q.genre ? [] : fresh, hasMore: false}));
  const app = await fakeApp({server: fakeServer({albums: played, similar: async () => known, songs})});
  app.settings.set({crossfadeSec: 0, mixStyle: 'set', discover: 'adventurous'});
  app.player.play([by('Ann', 1)], {context});
  await wait();
  app.player.seek(170_000);
  await wait();
  expect(isFresh(app.player.getState().queue[1].song.artist)).toBe(false);
});

test('it says why a new artist plays, with a way to hear more', async () => {
  const app = await fakeApp({server: fakeServer({albums: played, similar: async () => [fresh[0]]})});
  app.settings.set({crossfadeSec: 0, mixStyle: 'set', discover: 'adventurous'});
  app.player.play([by('Ann', 1)], {context});
  await wait();
  app.player.seek(170_000);
  await wait();
  app.player.next();
  await wait();
  vi.useRealTimers();
  show(app);
  expect(await screen.findByText(/New to you\. Goes with Ann/)).toBeTruthy();
  click('More of Newcomer');
  expect(app.view.get().stack.at(-1)).toEqual({name: 'artist', id: 'Newcomer'});
});

test('Settings: pick how much is new, and it is kept', async () => {
  vi.useRealTimers();
  const app = await fakeApp();
  show(app);
  app.go({name: 'settings'});
  await screen.findByLabelText('Discover');
  type('Discover', 'familiar');
  expect(app.settings.get().discover).toBe('familiar');
  expect(createSettings(fakeKv({[SETTINGS_KEY]: '{"discover":"wild"}'})).get().discover).toBe('mix');
});
