// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import type {EngineItem} from '../src/shared';
import {createPerformer} from '../src/sound/performer';
import type {SongShape} from '../src/sound/shape';
import {createWebEngine} from '../src/sound/webEngine';
import {ClockDeck} from './clockDeck';

const song = (key: string): EngineItem =>
  ({key, url: `http://m.test/${key}`, durationMs: 120_000, codec: 'mp3', container: 'mp3', gainDb: 0, join: 'crossfade'}) as EngineItem;
const beat = {atMs: 0, everyMs: 500};
const shape: SongShape = {startMs: 0, endMs: 120_000, gaps: [], first: beat, last: beat};
const clock = (): number => Date.now() / 1000;
let decks: [ClockDeck, ClockDeck];
let engine: ReturnType<typeof createWebEngine>;
let dj: ReturnType<typeof createPerformer>;
let cuts: Array<[from: number, length: number]>;
let stops: number[];
let speeds: number[];

const setUp = (atMs: number): void => {
  vi.useFakeTimers({now: 1_000_000});
  decks = [new ClockDeck(), new ClockDeck()];
  // Real players take a moment to get going after a jump.
  for (const one of decks) one.late = 40;
  [cuts, stops, speeds] = [[], [], []];
  engine = createWebEngine({
    output: {decks, setVolume: () => undefined, wake: () => undefined, hear: () => undefined},
    files: {want: () => undefined, look: (url) => ({src: `blob:${url.slice(-1)}`, error: '', trouble: false})},
    shapes: {look: () => shape, exact: (url) => `exact:${url.slice(-1)}`, keep: () => undefined},
    canPlay: () => true,
    now: () => Date.now(),
  });
  engine.setOptions({crossfadeMs: 12_000, repeat: 'off'});
  engine.load([song('a'), song('b')], 0, atMs, true);
  dj = createPerformer({
    rack: {turn: vi.fn(), reset: vi.fn()},
    clock,
    engine,
    loops: {
      cut: async (_src, from, length) => (cuts.push([from, length]), {} as AudioBuffer),
      start: () => undefined,
      stop: (at) => void stops.push(at),
      speed: (rate) => void speeds.push(rate),
    },
  });
  vi.advanceTimersByTime(200);
};
beforeEach(() => setUp(20_000));
afterEach(() => vi.useRealTimers());

/** Lets go, and tells where the song is when it is heard again. */
const drop = async (): Promise<number> => {
  await dj.loop(4);
  const at = stops[stops.length - 1];
  expect(at).toBeGreaterThanOrEqual(clock());
  await vi.advanceTimersByTimeAsync(Math.round((at - clock()) * 1000));
  return engine.status().positionMs;
};
const close = (got: number, want: number): void => expect(Math.abs(got - want)).toBeLessThan(12);

test('after 45 seconds of looping the song goes on right behind the hook', async () => {
  await dj.loop(4);
  await vi.advanceTimersByTimeAsync(45_130);
  const [from, length] = cuts[0];
  expect(length).toBe(2000);
  close(await drop(), from + length);
  // And from there it simply plays, at its own speed.
  const at = engine.status().positionMs;
  await vi.advanceTimersByTimeAsync(3000);
  close(engine.status().positionMs, at + 3000);
  expect(decks[0].rate).toBe(1);
  expect(dj.state.get().loop).toBe('off');
});

test('it lands there whenever the button is pressed, and for every size', async () => {
  for (const beats of [0.25, 0.5, 1, 2, 8]) {
    for (const wait of [2000, 7010, 9490, 9990]) {
      vi.useRealTimers();
      setUp(20_000);
      await dj.loop(beats);
      await vi.advanceTimersByTimeAsync(wait);
      const began = clock();
      close(await drop(), cuts[0][0] + Math.max(500, beats * 500));
      expect(clock() - began).toBeLessThan(Math.max(1.01, beats * 0.5 + 0.01));
    }
  }
});

test('revved up from four beats to a quarter, it still drops behind the whole hook, on a beat', async () => {
  await dj.loop(4);
  const hook = cuts[0][0];
  const start = clock() + (hook - engine.status().positionMs) / 1000;
  for (const beats of [2, 1, 0.5, 0.25]) {
    await vi.advanceTimersByTimeAsync(4170);
    expect(await dj.resize(beats)).toBe(true);
  }
  await vi.advanceTimersByTimeAsync(4170);
  close(await drop(), hook + 2000);
  const beatsIn = (clock() - start) / 0.5;
  expect(Math.abs(beatsIn - Math.round(beatsIn))).toBeLessThan(0.03);
});

test('a longer loop plays on into its new part', async () => {
  await dj.loop(2);
  await vi.advanceTimersByTimeAsync(3000);
  await dj.resize(4);
  await vi.advanceTimersByTimeAsync(5000);
  close(await drop(), cuts[0][0] + 2000);
});

test('faster or slower in the loop: it goes along, and so does the song after the drop', async () => {
  engine.setHand(true);
  await dj.loop(4);
  await vi.advanceTimersByTimeAsync(5000);
  engine.setTempo(0, 1.1);
  await vi.advanceTimersByTimeAsync(9000);
  expect(speeds).toEqual([1.1]);
  close(await drop(), cuts[0][0] + 2000);
  await vi.advanceTimersByTimeAsync(100);
  expect(decks[0].rate).toBe(1.1);
});

test('a loop near the end holds off the next song until it is let go', async () => {
  setUp(105_000);
  await dj.loop(4);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(engine.status().key).toBe('a');
  await drop();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(engine.status().key).toBe('b');
});

test('Mix now ends the loop and goes to the next song', async () => {
  await dj.loop(4);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(dj.mixNow()).toBe(true);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(dj.state.get().loop).toBe('off');
  expect(engine.status().key).toBe('b');
});

test('jumping in the song ends the loop at the new place', async () => {
  await dj.loop(4);
  await vi.advanceTimersByTimeAsync(10_000);
  engine.seek(60_000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(dj.state.get().loop).toBe('off');
  close(engine.status().positionMs, 61_000);
});

test('pausing while the loop is on its way out ends it at once', async () => {
  await dj.loop(8);
  await vi.advanceTimersByTimeAsync(5000);
  await dj.loop(8);
  engine.pause();
  await vi.advanceTimersByTimeAsync(50);
  expect(stops[stops.length - 1]).toBeLessThanOrEqual(clock());
  expect(engine.held()).toBe(false);
});

test('Stutter leaves the song running underneath', async () => {
  const at = engine.status().positionMs;
  await dj.loop(0.25, true);
  await vi.advanceTimersByTimeAsync(4000);
  close(engine.status().positionMs, at + 4000);
  expect(engine.held()).toBe(false);
});
