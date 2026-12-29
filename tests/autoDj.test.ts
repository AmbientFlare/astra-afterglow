// @vitest-environment node
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {EngineItem} from '../src/shared';
import type {SongShape} from '../src/sound/shape';
import {createWebEngine, openLoud} from '../src/sound/webEngine';
import {ClockDeck} from './clockDeck';
import {FakePlatter} from './fakePlatter';

const song = (key: string): EngineItem =>
  ({key, url: `http://m.test/${key}`, durationMs: 120_000, codec: 'mp3', container: 'mp3', gainDb: 0, join: 'crossfade'}) as EngineItem;
const beat = {atMs: 0, everyMs: 500};
const shape: SongShape = {startMs: 0, endMs: 120_000, gaps: [], first: beat, last: beat};
let decks: [ClockDeck, ClockDeck];
let platters: [FakePlatter, FakePlatter];
let engine: ReturnType<typeof createWebEngine>;
let whole = false;
const go = async (ms: number): Promise<void> => {
  for (let at = 0; at < ms; at += 50) {
    await vi.advanceTimersByTimeAsync(50);
    platters.forEach((one) => one.look());
  }
};
beforeEach(async () => {
  vi.useFakeTimers();
  whole = false;
  decks = [new ClockDeck(), new ClockDeck()];
  platters = [new FakePlatter(), new FakePlatter()];
  engine = createWebEngine({
    output: {decks, platters, setVolume: () => undefined, wake: () => undefined, hear: () => undefined},
    files: {want: () => undefined, look: (url) => ({src: `blob:${url.slice(-1)}`, error: '', trouble: false})},
    shapes: {look: () => shape, exact: (url) => `exact:${url.slice(-1)}`, keep: () => undefined},
    canPlay: () => true,
    now: () => Date.now(),
    wholeSongs: () => whole,
  });
  engine.setOptions({crossfadeMs: 8000, repeat: 'off'});
  engine.setReadyEarly(true);
  engine.load(['a', 'b', 'c', 'd', 'e'].map(song), 0, 20_000, true);
  await go(300);
});
afterEach(() => vi.useRealTimers());

describe('Auto DJ on', () => {
  it('gives the mix to whoever takes the fader, and mixes the next one itself again', async () => {
    engine.setFader(0.4);
    expect(engine.hand()).toBe(true);
    await go(2000);
    engine.setFader(1);
    expect(engine.status().key).toBe('b');
    engine.setFader(0.99);
    expect(engine.hand()).toBe(false);
    engine.seek(100_000);
    await go(22_000);
    expect(engine.status().key).toBe('c');
  });

  it('goes on by itself after somebody only touched the speed', async () => {
    engine.setTempo(0, 1.04);
    await go(1000);
    expect(engine.hand()).toBe(true);
    engine.seek(95_000);
    await go(26_000);
    expect(engine.status().key).toBe('b');
    expect(engine.hand()).toBe(false);
  });

  it('plays whole songs with a short fade when asked', async () => {
    whole = true;
    engine.setOptions({crossfadeMs: 3000, repeat: 'off'});
    engine.seek(114_000);
    await go(2500);
    expect(engine.status().key).toBe('a');
    await go(1500);
    expect(engine.status().key).toBe('b');
    expect(decks[1].rate).toBe(1);
  });
});

describe('Auto DJ off, one song after another', () => {
  it('does one mix when asked, and then none', async () => {
    engine.setMode('turns');
    await go(300);
    expect(engine.mixNow()).toBe(true);
    await go(20_000);
    expect(engine.status().key).toBe('b');
    expect(engine.hand()).toBe(true);
    engine.seek(108_000);
    await go(9000);
    expect(engine.status().key).toBe('b');
    await go(4000);
    expect(engine.status().key).toBe('c');
  });
});

describe('Auto DJ off, two free decks', () => {
  it('takes the song over where it is, with the next one on the other deck', async () => {
    engine.setMode('free');
    const at = engine.status().positionMs;
    await go(500);
    expect(engine.free()).not.toBeNull();
    expect(engine.status()).toMatchObject({key: 'a', state: 'playing'});
    expect(engine.status().positionMs).toBeCloseTo(at + 500, -2);
    expect(engine.decks().map((one) => [one.key, one.running])).toEqual([['a', true], ['b', false]]);
    expect(decks.map((one) => one.on)).toEqual([false, false]);
  });

  it('is loud on both sides in the middle, and the louder song counts', async () => {
    expect(openLoud(0.5)).toEqual([1, 1]);
    engine.setMode('free');
    await go(500);
    engine.free()!.play(1);
    engine.setFader(0.5);
    await go(1000);
    expect(engine.status().key).toBe('a');
    engine.setFader(1);
    await go(200);
    expect(engine.status().key).toBe('b');
    await go(10_000);
    expect(engine.decks()[0].key).toBe('c');
    expect(engine.fader()).toBe(1);
  });

  it('gives the music back to Auto DJ without a jump', async () => {
    engine.setMode('free');
    await go(500);
    engine.free()!.loop(0, 4);
    engine.free()!.tempo(0, 1.05);
    engine.free()!.play(1);
    engine.setFader(0.3);
    await go(3000);
    const before = engine.status().positionMs;
    engine.setMode('auto');
    await go(3500);
    expect(engine.free()).toBeNull();
    expect(engine.status()).toMatchObject({key: 'a', state: 'playing'});
    expect(engine.status().positionMs - before).toBeGreaterThan(3300);
    expect(engine.status().positionMs - before).toBeLessThan(3800);
    expect(decks.map((one) => one.on)).toEqual([true, false]);
    expect(platters.map((one) => one.on)).toEqual([false, false]);
    await go(13_000);
    expect(decks[0].rate).toBe(1);
    engine.seek(100_000);
    await go(21_000);
    expect(engine.status().key).toBe('b');
  });

  it('does one automatic mix when asked and comes back', async () => {
    engine.setMode('free');
    await go(500);
    expect(engine.mixNow()).toBe(true);
    await go(30_000);
    expect(engine.status()).toMatchObject({key: 'b', state: 'playing'});
    expect(engine.free()).not.toBeNull();
    expect(engine.decks()[0].key).toBe('c');
  });

  it('pauses, goes on, seeks and picks another song like any player', async () => {
    engine.setMode('free');
    await go(500);
    engine.pause();
    await go(300);
    expect(engine.status().state).toBe('paused');
    engine.play();
    await go(300);
    expect(engine.status().state).toBe('playing');
    engine.seek(60_000);
    expect(engine.status().positionMs).toBeCloseTo(60_000, -2);
    engine.jump('d');
    await go(600);
    expect(engine.status()).toMatchObject({key: 'd', state: 'playing'});
    expect(engine.free()).not.toBeNull();
    engine.stop();
    expect(engine.status().state).toBe('idle');
    expect(platters.some((one) => one.on)).toBe(false);
  });

  it('ends when the queue does', async () => {
    engine.setMode('free');
    engine.jump('e');
    await go(600);
    engine.seek(119_500);
    await go(1000);
    expect(engine.status().state).toBe('ended');
  });
});
