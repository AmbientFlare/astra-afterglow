// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import type {EngineItem} from '../src/shared';
import {faderLoud, inStep} from '../src/sound/deckMath';
import type {SongShape} from '../src/sound/shape';
import {createWebEngine} from '../src/sound/webEngine';
import {ClockDeck} from './clockDeck';

const song = (key: string): EngineItem =>
  ({key, url: `http://m.test/${key}`, durationMs: 120_000, codec: 'mp3', container: 'mp3', gainDb: 0, join: 'crossfade'}) as EngineItem;
const shape = (everyMs: number, atMs = 0): SongShape => {
  const beat = {atMs, everyMs};
  return {startMs: 0, endMs: 120_000, gaps: [], first: beat, last: beat};
};
let decks: [ClockDeck, ClockDeck];
let shapes: Record<string, SongShape | null>;
let engine: ReturnType<typeof createWebEngine>;
beforeEach(() => {
  vi.useFakeTimers();
  decks = [new ClockDeck(), new ClockDeck()];
  shapes = {a: shape(500), b: shape(480, 200), c: shape(500)};
  engine = createWebEngine({
    output: {decks, setVolume: () => undefined, wake: () => undefined, hear: () => undefined},
    files: {want: () => undefined, look: (url) => ({src: `blob:${url.slice(-1)}`, error: '', trouble: false})},
    shapes: {look: (url) => shapes[url.slice(-1)], exact: (url) => `exact:${url.slice(-1)}`, keep: () => undefined},
    canPlay: () => true,
    now: () => Date.now(),
  });
  engine.setOptions({crossfadeMs: 12_000, repeat: 'off'});
  engine.load([song('a'), song('b'), song('c')], 0, 20_000, true);
  vi.advanceTimersByTime(200);
  engine.setMode('turns');
  vi.advanceTimersByTime(200);
});
afterEach(() => vi.useRealTimers());

/** How far apart the beats of the two songs are, in ms. */
const apart = (): number =>
  Math.abs(((((decks[0].positionMs() / 500 - (decks[1].positionMs() - 200) / 480) % 1) + 1.5) % 1) - 0.5) * 500;

test('the fader is as loud in the middle as at its ends', () => {
  for (const at of [0, 0.3, 0.5, 1]) {
    const [a, b] = faderLoud(at);
    expect(a * a + b * b).toBeCloseTo(1);
  }
});

test('getting in step moves a song by half a beat at most, and never before its start', () => {
  expect(inStep(1100, {atMs: 0, everyMs: 500}, 5000, {atMs: 0, everyMs: 500}, 1)).toBeCloseTo(5100);
  expect(inStep(400, {atMs: 0, everyMs: 500}, 10, {atMs: 0, everyMs: 500}, 1)).toBeGreaterThanOrEqual(0);
});

test('the next song waits on the other deck, and is not mixed in by itself', () => {
  expect(engine.decks().map((one) => [one.key, one.running, one.current])).toEqual([['a', true, true], ['b', false, false]]);
  engine.seek(105_000);
  vi.advanceTimersByTime(8000);
  expect(engine.status().key).toBe('a');
  expect(decks[1].on).toBe(false);
});

test('moving the fader starts the other song on the beat, and at the end it is the playing one', () => {
  expect(engine.setFader(0.3)).toBe(true);
  expect(decks[1].on).toBe(true);
  expect(engine.status().key).toBe('a');
  vi.advanceTimersByTime(3000);
  expect(apart()).toBeLessThan(12);
  expect(decks[0].heard).toBeCloseTo(faderLoud(0.3)[0]);
  expect(decks[1].heard).toBeCloseTo(faderLoud(0.3)[1]);
  const at = decks[1].positionMs();
  engine.setFader(1);
  expect(engine.status().key).toBe('b');
  expect(engine.status().positionMs).toBeCloseTo(at, -2);
  expect(decks[1].heard).toBe(1);
  expect(decks[0].on).toBe(false);
  vi.advanceTimersByTime(200);
  expect(engine.decks()[0].key).toBe('c');
  expect(engine.fader()).toBe(1);
  engine.setFader(0);
  expect(engine.status().key).toBe('c');
});

test('the old song ends in the middle of a mix: the other one simply goes on', () => {
  engine.seek(118_000);
  engine.setFader(0.5);
  decks[0].onEnd();
  expect(engine.status()).toMatchObject({key: 'b', state: 'playing'});
  expect(decks[1].on).toBe(true);
});

test('nobody mixes: the music still goes on', () => {
  engine.seek(117_000);
  vi.advanceTimersByTime(2500);
  expect(engine.status()).toMatchObject({key: 'b', state: 'playing'});
});

test('back to automatic finishes a mix towards the louder song', () => {
  engine.setFader(0.3);
  engine.setMode('auto');
  expect(engine.status().key).toBe('a');
  expect(decks[0].heard).toBe(1);
  vi.advanceTimersByTime(3000);
  expect(decks[1].on).toBe(false);
  engine.setMode('turns');
  vi.advanceTimersByTime(200);
  engine.setFader(0.8);
  engine.setMode('auto');
  expect(engine.status().key).toBe('b');
  expect(decks[1].heard).toBe(1);
});

test('songs that are too far apart are not forced into step', () => {
  shapes.b = shape(350);
  expect(engine.setSync(true)).toBe(false);
  engine.setFader(0.5);
  vi.advanceTimersByTime(1000);
  expect(decks[1].rate).toBe(1);
});

test('the speed can be turned by hand, and pausing stops both decks', () => {
  engine.setTempo(1, 1.05);
  engine.setFader(0.5);
  vi.advanceTimersByTime(500);
  expect(decks[1].rate).toBeCloseTo(1.05);
  expect(engine.synced()).toBe(false);
  engine.pause();
  expect(decks.map((one) => one.on)).toEqual([false, false]);
  engine.play();
  expect(decks.map((one) => one.on)).toEqual([true, true]);
});

test('a song taken out of the queue leaves the other deck', () => {
  engine.setFader(0.5);
  engine.update([song('a'), song('c')]);
  vi.advanceTimersByTime(200);
  expect(engine.decks()[1].key).toBe('c');
  expect(decks[0].heard).toBe(1);
});

test('another song in the queue goes to the other deck, and a moved one stays on it', () => {
  const moved = (key: string, as: string): EngineItem => ({...song(key), key: as});
  engine.update([song('a'), moved('c', 'c2'), moved('b', 'b2')]);
  // Before the next look at the queue, nothing may break.
  expect(engine.decks()[1].key).not.toBe('c2');
  engine.setFader(0.1);
  vi.advanceTimersByTime(200);
  engine.setFader(0);
  engine.run(false);
  vi.advanceTimersByTime(200);
  expect(engine.decks()[1].key).toBe('c2');
  engine.run(true);
  // Taken out and put back, as dragging does.
  engine.update([song('a')]);
  engine.synced();
  engine.update([song('a'), moved('b', 'b3'), moved('c', 'c3')]);
  vi.advanceTimersByTime(200);
  expect(engine.decks()[1]).toMatchObject({key: 'c3', running: true});
  engine.setFader(1);
  expect(engine.status().key).toBe('c3');
});

test('in Advanced DJ the next song is on the other deck long before it is needed', () => {
  engine.setMode('auto');
  vi.advanceTimersByTime(200);
  expect(engine.decks()[1].key).toBe('');
  engine.setReadyEarly(true);
  vi.advanceTimersByTime(200);
  expect(engine.decks()[1]).toMatchObject({key: 'b', running: false});
  engine.update([song('a'), song('c'), song('b')]);
  vi.advanceTimersByTime(200);
  expect(engine.decks()[1].key).toBe('c');
  expect(engine.hand()).toBe(false);
  expect(decks[1].on).toBe(false);
  // It still mixes by itself.
  engine.seek(100_000);
  vi.advanceTimersByTime(20_000);
  expect(engine.status().key).toBe('c');
});

test('the decks can be looked at while nothing has played yet', () => {
  engine.load([], 0, 0, false);
  expect(engine.synced()).toBe(false);
  expect(engine.decks().map((one) => one.key)).toEqual(['', '']);
  expect(engine.grabFrom(null)).toBeNull();
});
