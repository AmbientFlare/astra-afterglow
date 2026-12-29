// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {ClockDeck} from './clockDeck';
import type {EngineItem} from '../src/shared';
import type {SongShape} from '../src/sound/shape';
import {createShapes} from '../src/sound/shapes';
import {EASE_MS} from '../src/sound/step';
import {createWebEngine} from '../src/sound/webEngine';
import {mixSeconds} from '../src/store/settings';

const song = (key: string, more: Partial<EngineItem> = {}): EngineItem =>
  ({key, url: `http://m.test/${key}`, durationMs: 120_000, codec: 'mp3', container: 'mp3', gainDb: 0, join: 'crossfade', ...more}) as EngineItem;
const shape = (everyMs: number, atMs = 0): SongShape => {
  const beat = {atMs, everyMs};
  return {startMs: 0, endMs: 120_000, gaps: [], first: beat, last: beat};
};

let decks: [ClockDeck, ClockDeck];
let shapes: Record<string, SongShape | null>;
let copies: string[];
let engine: ReturnType<typeof createWebEngine>;
beforeEach(() => {
  vi.useFakeTimers();
  decks = [new ClockDeck(), new ClockDeck()];
  shapes = {a: shape(500), b: shape(480, 200)};
  copies = ['a', 'b'];
  engine = createWebEngine({
    output: {decks, setVolume: () => undefined, wake: () => undefined, hear: () => undefined},
    files: {want: () => undefined, look: (url) => ({src: `blob:${url.slice(-1)}`, error: '', trouble: false})},
    shapes: {
      look: (url) => shapes[url.slice(-1)],
      exact: (url) => (copies.includes(url.slice(-1)) ? `exact:${url.slice(-1)}` : ''),
      keep: () => undefined,
    },
    canPlay: () => true,
    now: () => Date.now(),
  });
  engine.setOptions({crossfadeMs: 12_000, repeat: 'off'});
});
afterEach(() => vi.useRealTimers());

const play = (atMs: number, next: Partial<EngineItem> = {}): void => engine.load([song('a'), song('b', next)], 0, atMs, true);
/** How far apart the beats of the two songs sound, in ms. */
const apart = (): number => {
  const off = ((((decks[0].positionMs() / 500 - (decks[1].positionMs() - 200) / 480) % 1) + 1.5) % 1) - 0.5;
  return Math.abs(off) * 500;
};

test('the next song joins on the beat, stays on it, then goes back to its own speed', () => {
  decks[1].late = 90;
  play(100_000);
  const started = Date.now();
  while (engine.status().key === 'a' && Date.now() - started < 20_000) vi.advanceTimersByTime(50);
  expect(decks[0].positionMs()).toBeGreaterThanOrEqual(106_000);
  expect(decks[0].rate).toBe(1);
  for (let i = 0; i < 11; i++) {
    expect(apart()).toBeLessThan(12);
    vi.advanceTimersByTime(1000);
  }
  expect(decks[0].on).toBe(true);
  expect(decks[1].rate).toBeCloseTo(0.96, 1);
  vi.advanceTimersByTime(1500);
  expect(decks[0].on).toBe(false);
  vi.advanceTimersByTime(EASE_MS / 2);
  expect(decks[1].rate).toBeGreaterThan(0.965);
  expect(decks[1].rate).toBeLessThan(0.995);
  vi.advanceTimersByTime(EASE_MS);
  expect(decks[1].rate).toBe(1);
});

test('songs with no beat or another speed get a plain mix from the start', () => {
  for (const other of [null, shape(400)]) {
    shapes.b = other;
    play(100_000);
    vi.advanceTimersByTime(7900);
    expect(engine.status().key).toBe('a');
    vi.advanceTimersByTime(300);
    expect(engine.status().key).toBe('b');
    expect(engine.status().positionMs).toBeLessThan(400);
    expect(decks.map((one) => one.rate)).toEqual([1, 1]);
  }
});

test('album songs that belong together are not mixed', () => {
  play(100_000, {join: 'gapless'});
  vi.advanceTimersByTime(19_000);
  expect(engine.status().key).toBe('a');
});

test('pausing or going back during the silent start waits for the beat again', () => {
  play(100_000);
  while (!decks[1].on) vi.advanceTimersByTime(50);
  expect(decks[1].heard).toBe(0);
  engine.pause();
  vi.advanceTimersByTime(3000);
  expect(decks[1].on).toBe(false);
  expect(engine.status().key).toBe('a');
  engine.seek(103_000);
  engine.play();
  while (engine.status().key === 'a') vi.advanceTimersByTime(50);
  vi.advanceTimersByTime(500);
  expect(apart()).toBeLessThan(12);
});

test('skipping close to the end still mixes', () => {
  play(50_000);
  vi.advanceTimersByTime(100);
  engine.seek(112_000);
  vi.advanceTimersByTime(200);
  expect(engine.status().key).toBe('b');
  expect(decks[1].rate).toBe(1);
});

test('a compressed song is only trusted on the beat when it was never jumped in', () => {
  copies = ['b'];
  play(100_000);
  vi.advanceTimersByTime(8200);
  expect(decks.map((one) => one.rate)).toEqual([1, 1]);

  play(0);
  copies = ['a', 'b'];
  vi.advanceTimersByTime(100);
  expect(decks.map((one) => one.address)).toContain('blob:a');
  engine.seek(100_000);
  expect(decks.map((one) => one.address)).toContain('exact:a');
  expect(engine.status()).toMatchObject({state: 'playing', positionMs: 100_000});
  vi.advanceTimersByTime(8000);
  expect(engine.status().key).toBe('b');
  expect(decks.some((one) => one.rate !== 1)).toBe(true);
});

const quiet = (more: Partial<SongShape>): SongShape => ({...shape(500), first: null, last: null, ...more});

test('dead air at the end is never played, mixed or not', () => {
  const dead = quiet({endMs: 90_000, gaps: [{fromMs: 90_000, toMs: 120_000}]});
  shapes = {a: dead, b: quiet({gaps: [{fromMs: 0, toMs: 3000}]})};
  play(77_000);
  vi.advanceTimersByTime(1200);
  expect(engine.status().key).toBe('b');
  expect(engine.status().positionMs).toBeGreaterThan(2800);

  engine.setOptions({crossfadeMs: 0, repeat: 'off'});
  play(89_000);
  vi.advanceTimersByTime(1000);
  expect(engine.status().key).toBe('a');
  vi.advanceTimersByTime(600);
  expect(engine.status()).toMatchObject({key: 'b', state: 'playing'});
  expect(decks.filter((one) => one.on)).toHaveLength(1);
});

test('dead air at the end of the last song ends the list', () => {
  shapes.a = quiet({endMs: 90_000, gaps: [{fromMs: 90_000, toMs: 120_000}]});
  engine.load([song('a')], 0, 89_000, true);
  vi.advanceTimersByTime(1500);
  expect(engine.status().state).toBe('ended');
  expect(decks[0].on).toBe(false);
});

test('a long hole before a hidden song is jumped over', () => {
  shapes.a = quiet({gaps: [{fromMs: 30_000, toMs: 60_000}]});
  engine.load([song('a')], 0, 29_000, true);
  vi.advanceTimersByTime(1500);
  expect(engine.status().positionMs).toBeGreaterThan(59_800);
  expect(engine.status().positionMs).toBeLessThan(60_300);
});

test('an album song that fades away is mixed into the next one', () => {
  shapes = {a: quiet({endMs: 100_000}), b: quiet({})};
  play(87_000, {join: 'gapless'});
  vi.advanceTimersByTime(1200);
  expect(engine.status().key).toBe('b');
});

test('songs are studied one at a time, and a failure means no beat', async () => {
  vi.useRealTimers();
  const asked: string[] = [];
  const all = createShapes(async (src) => {
    asked.push(src);
    if (src === 'bad') throw new Error('no');
    return {shape: shape(500), exact: 'exact'};
  });
  expect(all.look('a', '')).toBe(undefined);
  expect(all.look('a', 'bad')).toBe(undefined);
  expect(all.look('b', 'good')).toBe(undefined);
  expect(asked).toEqual(['bad']);
  await vi.waitFor(() => expect(all.look('a', 'bad')).toBe(null));
  all.look('b', 'good');
  await vi.waitFor(() => expect(all.look('b', 'good')).toEqual(shape(500)));
  all.keep(['a'], ['exact']);
  expect(all.exact('b')).toBe('exact');
  all.keep(['a'], []);
  expect(all.exact('b')).toBe('');
  expect(all.look('a', '')).toBe(null);
});

test('the mix is off or 8 to 20 seconds', () => {
  expect([0, 3, 6, 8, 14, 20, 40].map(mixSeconds)).toEqual([0, 8, 8, 8, 14, 20, 20]);
});

test('Mix now brings the next song in soon, on the beat', () => {
  play(20_000);
  vi.advanceTimersByTime(500);
  expect(engine.mixNow()).toBe(true);
  const started = Date.now();
  while (engine.status().key === 'a' && Date.now() - started < 20_000) vi.advanceTimersByTime(50);
  expect(Date.now() - started).toBeLessThan(5500);
  for (let i = 0; i < 6; i++) {
    expect(apart()).toBeLessThan(12);
    vi.advanceTimersByTime(1000);
  }
  vi.advanceTimersByTime(4000);
  expect(decks[0].on).toBe(false);
  // Only that one change was asked for.
  vi.advanceTimersByTime(20_000);
  expect(engine.status()).toMatchObject({key: 'b', state: 'playing'});
});

test('Mix now also works without a beat, between album songs and with mixing off', () => {
  shapes.b = null;
  engine.setOptions({crossfadeMs: 0, repeat: 'off'});
  play(20_000, {join: 'gapless'});
  vi.advanceTimersByTime(500);
  expect(engine.mixNow()).toBe(true);
  vi.advanceTimersByTime(1500);
  expect(engine.status().key).toBe('b');
  expect(decks[0].on).toBe(true);
  vi.advanceTimersByTime(4500);
  expect(decks[0].on).toBe(false);
});

test('Mix now says so when nothing comes next, and moving in the song takes it back', () => {
  engine.load([song('a')], 0, 20_000, true);
  vi.advanceTimersByTime(500);
  expect(engine.mixNow()).toBe(false);
  play(20_000);
  vi.advanceTimersByTime(500);
  engine.mixNow();
  engine.seek(40_000);
  vi.advanceTimersByTime(15_000);
  expect(engine.status().key).toBe('a');
});

test('knows when the next beat and the next bar come', () => {
  play(20_100);
  const grid = engine.grid()!;
  expect(grid.everyMs).toBe(500);
  expect(grid.toBeatMs).toBeCloseTo(400, 0);
  expect(grid.toBarMs).toBeCloseTo(1900, 0);
  shapes.a = null;
  expect(engine.grid()).toBeNull();
});
