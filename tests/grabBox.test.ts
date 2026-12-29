// @vitest-environment node
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {bend} from '../src/sound/bend';
import {createGrabBox, fold, type Grab, type GrabBox, type GrabSource} from '../src/sound/grabBox';

const buffer = (duration: number): AudioBuffer =>
  ({duration, numberOfChannels: 1, sampleRate: 1000, getChannelData: () => new Float32Array(Math.round(duration * 1000))}) as unknown as AudioBuffer;
const voice = {stop: vi.fn(), speed: vi.fn()};
const sound = {
  decode: vi.fn(async () => buffer(2)),
  cut: vi.fn(async (_src: string, _from: number, ms: number): Promise<AudioBuffer | null> => buffer(ms / 1000)),
  make: vi.fn((channels: Float32Array[]) => buffer(channels[0].length / 1000)),
  play: vi.fn((..._: unknown[]) => voice),
  hush: vi.fn(),
};
let saved: Map<string, unknown>;
let grid: {everyMs: number; toBeatMs: number; toBarMs: number} | null;
let from: GrabSource | null;
let playing: boolean;
let keep: boolean;
let box: GrabBox;
const clock = (): number => Date.now() / 1000;
const ask = vi.fn(async (task: (id: number) => unknown) => {
  const {bend: channels, rate, by} = task(1) as {bend: Float32Array[]; rate: number; by: number};
  return bend(channels, rate, by);
});
const make = (): GrabBox => createGrabBox({
  sound, ask: ask as never, clock, grid: () => grid, playing: () => playing, keepPitch: () => keep, from: () => from, title: () => 'Teardrop',
  blobs: {
    all: async <T>() => [...saved.values()] as T[],
    put: async (_t, id, value) => void saved.set(id, value),
    remove: async (_t, id) => void saved.delete(id),
  },
});
beforeEach(() => {
  vi.useFakeTimers({now: 0});
  vi.clearAllMocks();
  saved = new Map();
  [playing, keep] = [true, false];
  grid = {everyMs: 500, toBeatMs: 200, toBarMs: 1200};
  from = {key: 'a', src: 'x', positionMs: 10_100, beat: {atMs: 0, everyMs: 500}, gainDb: 0, loop: null};
  box = make();
});
afterEach(() => vi.useRealTimers());

describe('grabbing', () => {
  it('takes whole beats that were just heard, and keeps them for next time', async () => {
    expect(await box.grab(0, 4)).toEqual({slot: 0, beats: 4, less: false, saved: true});
    expect(sound.cut).toHaveBeenCalledWith('x', 8000, 2000);
    expect((await box.grab(0, 1)) as object).toMatchObject({slot: 1});
    const again = make();
    await vi.advanceTimersByTimeAsync(0);
    expect(again.list.get().grabs.slice(0, 3).map((one) => one?.name)).toEqual(['Teardrop 4', 'Teardrop 1', undefined]);
  });
  it('takes a press just before the beat as that beat', async () => {
    from!.positionMs = 9_900;
    await box.grab(0, 4);
    expect(sound.cut).toHaveBeenCalledWith('x', 8000, 2000);
  });
  it('takes less near the start, and the loop where there is one', async () => {
    from!.positionMs = 4_600;
    expect(await box.grab(0, 32)).toMatchObject({beats: 8, less: true});
    from!.loop = {fromMs: 3000, toMs: 4000};
    expect(await box.grab(0, 32)).toMatchObject({beats: 2, less: false});
    expect(sound.cut).toHaveBeenLastCalledWith('x', 3000, 1000);
  });
  it('says why it cannot', async () => {
    from!.positionMs = 100;
    expect(await box.grab(0, 4)).toBe('short');
    from!.positionMs = 10_000;
    sound.cut.mockResolvedValueOnce(null);
    expect(await box.grab(0, 4)).toBe('failed');
    for (let i = 0; i < 8; i++) await box.grab(0, 4);
    expect(await box.grab(0, 4)).toBe('full');
    await box.remove(3);
    expect(await box.grab(0, 4)).toMatchObject({slot: 3});
    from = null;
    expect(await box.grab(0, 4)).toBe('nothing');
  });
});

describe('dropping', () => {
  it('starts on the bar, over the song, and its lamp follows', async () => {
    await box.grab(0, 4);
    expect(await box.hit(0)).toBe(true);
    expect(sound.play).toHaveBeenCalledWith(expect.anything(), 1.2, 0.9, 1, 0);
    expect(sound.hush).not.toHaveBeenCalled();
    expect(box.lamps.get().pads[0]).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1300);
    expect(box.lamps.get().pads[0]).toBe('on');
    await vi.advanceTimersByTimeAsync(2000);
    expect(box.lamps.get().pads[0]).toBe('off');
  });
  it('keeps the place in the bar it was taken from', async () => {
    from!.positionMs = 10_600;
    await box.grab(0, 4);
    expect((saved.get('0') as Grab).phase).toBe(1);
    await box.hit(0);
    expect(sound.play.mock.calls[0][1]).toBeCloseTo(1.7);
  });
  it('waits only for the beat when it is short, and again with each press', async () => {
    await box.grab(0, 1);
    await box.hit(0);
    expect(sound.play.mock.calls[0][1]).toBeCloseTo(0.2);
    await vi.advanceTimersByTimeAsync(300);
    grid!.toBarMs = 900;
    await box.hit(0);
    expect(sound.play).toHaveBeenCalledTimes(2);
  });
  it('takes the place of the song, and gives it back', async () => {
    await box.grab(0, 4);
    await box.change(0, {how: 'swap'});
    await box.hit(0);
    expect(sound.hush).toHaveBeenLastCalledWith(1.2, 3.2, 0.002);
    await vi.advanceTimersByTimeAsync(1500);
    await box.hit(0);
    expect(voice.stop).toHaveBeenCalledWith(1.5);
    expect(sound.hush).toHaveBeenLastCalledWith(1.5, 1.5, 0.004);
    await box.change(0, {how: 'fade'});
    await box.hit(0);
    expect(sound.play.mock.calls.at(-1)![4]).toBeCloseTo(0.5);
  });
  it('fits another speed, with the pitch left alone when it is far or asked for', async () => {
    await box.grab(0, 4);
    grid!.everyMs = 480;
    await box.hit(0);
    expect(ask).not.toHaveBeenCalled();
    expect(sound.play.mock.calls[0][3]).toBeCloseTo(500 / 480);
    box.stop();
    grid!.everyMs = 400;
    await box.hit(0);
    expect(ask).toHaveBeenCalledTimes(1);
    const [made, , , rate] = sound.play.mock.calls[1] as [AudioBuffer, number, number, number];
    expect(made.duration / rate).toBeCloseTo(1.6, 2);
    expect([fold(2), fold(0.5), fold(1.2)]).toEqual([1, 1, 1.2]);
  });
  it('follows the speed while it plays, and stops with the music', async () => {
    await box.grab(0, 8);
    await box.hit(0);
    await vi.advanceTimersByTimeAsync(1500);
    grid!.everyMs = 490;
    await vi.advanceTimersByTimeAsync(50);
    expect(voice.speed).toHaveBeenCalledTimes(1);
    expect(voice.speed.mock.calls[0][0]).toBeCloseTo(500 / 490);
    playing = false;
    await vi.advanceTimersByTimeAsync(50);
    expect(voice.stop).toHaveBeenCalled();
    expect(box.lamps.get().pads[0]).toBe('off');
  });
});

it('bends a sound without changing its pitch', () => {
  const rate = 44_100;
  const tone = Float32Array.from({length: rate * 2}, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate));
  const [made] = bend([tone], rate, 1.25);
  expect(made.length).toBe(Math.round((rate * 2) / 1.25));
  let ups = 0;
  for (let i = 10_001; i < 54_101; i++) if (made[i - 1] < 0 && made[i] >= 0) ups++;
  expect(Math.abs(ups - 440)).toBeLessThan(6);
});
