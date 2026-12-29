import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {EngineItem} from '../src/shared';
import type {SongShape} from '../src/sound/shape';
import {createTwoDecks, STOPPED_MS, UNHEARD_MS} from '../src/sound/twoDecks';
import {FakePlatter} from './fakePlatter';

const item = (n: number): EngineItem => ({key: `k${n}`, url: `u${n}`, durationMs: 120_000, gainDb: 0, codec: 'mp3', container: 'mp3', join: 'crossfade'}) as unknown as EngineItem;
/** 120 beats a minute; the second song a little faster. */
const shape = (one: EngineItem): SongShape => {
  const beat = {atMs: 100, everyMs: one.url === 'u2' ? 480 : 500};
  return {startMs: 100, endMs: 120_000, first: beat, last: beat, gaps: []} as unknown as SongShape;
};
const setup = async (count = 5, repeat: 'off' | 'one' | 'all' = 'off') => {
  const platters: [FakePlatter, FakePlatter] = [new FakePlatter(), new FakePlatter()];
  let items = Array.from({length: count}, (_, i) => item(i + 1));
  const loud = [1, 0];
  const decks = createTwoDecks({
    platters, items: () => items, repeat: () => repeat, skip: () => false, exact: (one) => `x-${one.url}`, shape, startOf: () => 0,
    loud: (side) => loud[side], level: () => undefined, open: (side) => void ((loud[side] = 1), (loud[1 - side] = 0)), now: () => Date.now(),
  });
  const go = async (ms: number): Promise<void> => {
    for (let at = 0; at < ms; at += 50) {
      await vi.advanceTimersByTimeAsync(50);
      platters.forEach((one) => one.look());
      decks.tick();
    }
  };
  await decks.adopt(0, items[0], 'x-u1');
  decks.set(0, {positionMs: 10_000, rate: 1, running: true, used: true});
  await go(200);
  return {platters, decks, loud, go, setItems: (next: EngineItem[]) => ((items = next), decks.queueChanged())};
};
const on = (decks: Awaited<ReturnType<typeof setup>>['decks']): Array<string | undefined> => [0, 1].map((side) => decks.view(side).item?.key);

describe('two decks', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('loads the next song on the free deck, and the one after it once the first is off the speakers', async () => {
    const {decks, loud, go} = await setup();
    expect(on(decks)).toEqual(['k1', 'k2']);
    expect(decks.play(1)).toBe(true);
    await go(1000);
    expect(decks.current()).toBe(0);
    [loud[0], loud[1]] = [0.7, 0.7];
    await go(20_000);
    expect(on(decks)).toEqual(['k1', 'k2']);
    [loud[0], loud[1]] = [0, 1];
    await go(UNHEARD_MS / 2);
    expect(decks.current()).toBe(1);
    expect(on(decks)[0]).toBe('k1');
    await go(UNHEARD_MS);
    expect(on(decks)).toEqual(['k3', 'k2']);
    expect(decks.view(0).running).toBe(false);
  });

  it('stops one deck without the other', async () => {
    const {decks, loud, go} = await setup();
    [loud[0], loud[1]] = [1, 1];
    decks.play(1);
    decks.pause(0);
    await go(100);
    expect([decks.view(0).running, decks.view(1).running, decks.current()]).toEqual([false, true, 1]);
    await go(STOPPED_MS + 200);
    expect(on(decks)).toEqual(['k3', 'k2']);
  });

  it('leaves a stopped song alone when the other deck is silent too', async () => {
    const {decks, go} = await setup();
    decks.pause(0);
    await go(20_000);
    expect(decks.running()).toBe(false);
    expect(on(decks)).toEqual(['k1', 'k2']);
  });

  it('starts the other deck when a song runs out, and makes it heard', async () => {
    const {decks, loud, go} = await setup(3);
    decks.seek(0, 119_000);
    await go(1500);
    expect(decks.current()).toBe(1);
    expect(decks.view(1).running).toBe(true);
    expect(loud).toEqual([0, 1]);
    await go(STOPPED_MS + 500);
    expect(on(decks)).toEqual(['k3', 'k2']);
    decks.seek(1, 119_500);
    await go(1000);
    decks.seek(0, 119_500);
    await go(1000);
    expect(decks.over()).toBe(true);
  });

  it('keeps the other deck on the beat, whatever the speed of the first', async () => {
    const {decks, platters, go} = await setup();
    decks.tempo(0, 1.05);
    decks.play(1);
    await go(5000);
    const beat = (side: number, every: number): number => (((platters[side].positionMs() - 100) / every) % 1 + 1) % 1;
    const off = Math.abs(beat(0, 500) - beat(1, 480));
    expect(Math.min(off, 1 - off)).toBeLessThan(0.02);
    expect(decks.view(1).rate).toBeCloseTo(1.05 * 0.96, 3);
  });

  it('has a cue button like a real one', async () => {
    const {decks, go} = await setup();
    decks.seek(1, 5000);
    decks.cueDown(1);
    decks.cueUp(1);
    expect(decks.view(1).cueMs).toBe(5000);
    decks.cueDown(1);
    await go(400);
    expect(decks.view(1).running).toBe(true);
    expect(decks.current()).toBe(0);
    decks.cueUp(1);
    expect([decks.view(1).running, decks.view(1).positionMs]).toEqual([false, 5000]);
    decks.cueDown(1);
    await go(100);
    decks.play(1);
    decks.cueUp(1);
    expect(decks.view(1).running).toBe(true);
    decks.cueDown(1);
    expect([decks.view(1).running, decks.view(1).positionMs]).toEqual([false, 5000]);
  });

  it('loops on the beat on both decks at once, and carries on from a loop made shorter', async () => {
    const {decks, go} = await setup();
    decks.play(1);
    expect(decks.loop(0, 4)).toBe(true);
    expect(decks.loop(1, 1)).toBe(true);
    await go(45_000);
    const {loop, positionMs} = decks.view(0);
    expect(loop!.toMs - loop!.fromMs).toBe(2000);
    expect((loop!.fromMs - 100) % 500).toBe(0);
    expect(positionMs).toBeLessThan(loop!.toMs);
    decks.scaleLoop(0, 0.25);
    await go(3000);
    decks.loop(0, 1);
    const at = decks.view(0).positionMs;
    expect(at).toBeLessThan(loop!.fromMs + 500);
    await go(1000);
    expect(decks.view(0).positionMs).toBeCloseTo(at + 1000, -1);
    expect(decks.reloop(0)).toBe(true);
    expect(decks.view(0).positionMs).toBe(loop!.fromMs);
  });

  it('jumps by beats and takes a running loop along', async () => {
    const {decks} = await setup();
    decks.loop(0, 4);
    const before = decks.view(0);
    decks.beatJump(0, 16);
    const after = decks.view(0);
    expect(after.positionMs - before.positionMs).toBeCloseTo(8000, 0);
    expect(after.loop!.fromMs - before.loop!.fromMs).toBe(8000);
    expect(after.loop!.on).toBe(true);
  });

  it('puts any song on a deck, but not on one that people hear', async () => {
    const {decks, go} = await setup();
    expect(decks.load(0, item(4))).toBe(false);
    expect(decks.load(1, item(4))).toBe(true);
    await go(100);
    expect(on(decks)).toEqual(['k1', 'k4']);
  });

  it('follows a queue that somebody rearranged, but keeps a song that was set up', async () => {
    const {decks, go, setItems} = await setup();
    setItems([item(1), item(4), item(2), item(3)]);
    await go(100);
    expect(on(decks)[1]).toBe('k4');
    decks.seek(1, 3000);
    setItems([item(1), item(2), item(4)]);
    await go(100);
    expect(on(decks)[1]).toBe('k4');
  });

  it('plays one song over and over when asked', async () => {
    const {decks, go} = await setup(3, 'one');
    decks.seek(0, 119_500);
    await go(1500);
    expect([decks.current(), decks.view(0).running]).toEqual([0, true]);
  });
});
