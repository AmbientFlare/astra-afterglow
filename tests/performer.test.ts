// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createPerformer, type PerformerDeps} from '../src/sound/performer';

const part = {} as AudioBuffer;
let status: {key: string; state: string};
let changing: boolean;
let grid: ReturnType<PerformerDeps['engine']['grid']>;
let turn: ReturnType<typeof vi.fn>;
let loops: {cut: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>};
let songMs: number;
let held: boolean;
let dj: ReturnType<typeof createPerformer>;
beforeEach(() => {
  vi.useFakeTimers({now: 0});
  status = {key: 'a', state: 'playing'};
  changing = false;
  songMs = 20_000;
  held = false;
  grid = {everyMs: 500, toBeatMs: 300, toBarMs: 1300};
  turn = vi.fn();
  loops = {cut: vi.fn(async () => part), start: vi.fn(), stop: vi.fn(), speed: vi.fn()} as never;
  dj = createPerformer({
    rack: {turn: turn as never, reset: vi.fn()},
    clock: () => 10 + Date.now() / 1000,
    engine: {
      grid: () => grid,
      mixNow: () => (changing = true),
      changing: () => changing,
      loopFrom: () => ({src: 'blob:a', positionMs: songMs, rate: 1, side: 0}),
      status: () => status as never,
      pace: () => 1,
      hold: () => void (held = true),
      held: () => held,
      follow: () => undefined,
      letGo: () => void (held = false),
    },
    loops: loops as never,
  });
});
afterEach(() => vi.useRealTimers());

test('an effect waits for the beat, and the drop for the bar', () => {
  dj.press('build');
  expect(turn).toHaveBeenLastCalledWith('build', true, 10.3, 500);
  expect(dj.state.get().build).toBe('waiting');
  vi.advanceTimersByTime(300);
  expect(dj.state.get().build).toBe('on');
  dj.press('build');
  expect(turn.mock.lastCall![1]).toBe(false);
  expect(turn.mock.lastCall![2]).toBeCloseTo(11.6);
  vi.advanceTimersByTime(1300);
  expect(dj.state.get().build).toBe('off');
});

test('without a beat an effect starts at once', () => {
  grid = null;
  dj.press('echo');
  expect(turn).toHaveBeenLastCalledWith('echo', true, 10, 500);
});

test('a loop starts on a beat and ends at its seam', async () => {
  expect(await dj.loop(4)).toBe(true);
  expect(loops.cut).toHaveBeenCalledWith('blob:a', 20_300, 2000);
  expect(loops.start).toHaveBeenCalledWith(part, 10.3, 1, 0, 0);
  vi.advanceTimersByTime(3000);
  expect(dj.state.get().loop).toBe('on');
  await dj.loop(4);
  expect(loops.stop.mock.lastCall![0]).toBeCloseTo(14.3);
});

test('a loop leaves time to be cut out, and is dropped when that takes too long', async () => {
  grid = {everyMs: 500, toBeatMs: 100, toBarMs: 100};
  loops.cut.mockImplementation(async () => {
    vi.advanceTimersByTime(2700);
    return part;
  });
  expect(await dj.loop(1)).toBe(false);
  expect(loops.cut.mock.lastCall![1]).toBe(20_600);
  expect(loops.start).not.toHaveBeenCalled();
  expect(dj.state.get().loop).toBe('off');
});

test('pausing, another song and Reset all end the loop', async () => {
  for (const end of [() => (status.state = 'paused'), () => (status.key = 'b'), () => dj.reset()]) {
    status = {key: 'a', state: 'playing'};
    await dj.loop(4);
    vi.advanceTimersByTime(400);
    expect(dj.state.get().loop).toBe('on');
    end();
    vi.advanceTimersByTime(150);
    expect(dj.state.get().loop).toBe('off');
    expect(loops.stop).toHaveBeenCalled();
    loops.stop.mockClear();
  }
});

test('Mix now stays lit until the change has come', () => {
  dj.mixNow();
  vi.advanceTimersByTime(1000);
  expect(dj.state.get().mix).toBe('waiting');
  changing = false;
  vi.advanceTimersByTime(150);
  expect(dj.state.get().mix).toBe('off');
});

test('a loop gets shorter and longer without losing its beat', async () => {
  await dj.loop(4);
  vi.advanceTimersByTime(1000);
  expect(await dj.resize(2)).toBe(true);
  // It began at 10.3, so a round of two beats starts every second after that.
  const [, at, , , offset] = loops.start.mock.lastCall!;
  expect((at - 10.3) % 1).toBeCloseTo(0);
  expect(offset).toBe(0);
  expect(loops.cut.mock.lastCall).toEqual(['blob:a', 20_300, 1000]);
  expect(dj.looping.get().beats).toBe(2);
  expect(loops.stop).not.toHaveBeenCalled();
  expect(await dj.resize(1 / 64)).toBe(false);
  expect(await dj.resize(1000)).toBe(false);
  expect(dj.looping.get().beats).toBe(2);
});

test('a loop from here to here becomes whole beats', async () => {
  expect(await dj.loopOut()).toBe(false);
  expect(dj.loopIn()).toBe(true);
  songMs = 21_940;
  expect(await dj.loopOut()).toBe(true);
  expect(loops.cut.mock.lastCall).toEqual(['blob:a', 20_000, 2000]);
  expect(dj.looping.get().beats).toBe(4);
});

test('the start of a loop is forgotten with the song', () => {
  dj.loopIn();
  status.key = 'b';
  vi.advanceTimersByTime(150);
  expect(dj.looping.get().marked).toBe(false);
});

test('on a slow computer a loop starts a beat later, still in time', async () => {
  loops.cut.mockImplementation(async () => {
    vi.setSystemTime(900);
    return part;
  });
  expect(await dj.loop(4)).toBe(true);
  // Planned for 10.3. At 10.9 the next beat is 11.3: two beats into the loop.
  const [, at, , , offset] = loops.start.mock.lastCall!;
  expect(at).toBeCloseTo(11.3);
  expect(offset).toBeCloseTo(1);
});
