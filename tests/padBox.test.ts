// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {MADE, madeSound, type Made} from '../src/sound/madeSounds';
import {createPadBox, type PadBox} from '../src/sound/padBox';
import {equalOf, padsOf, setPad} from '../src/store/djSettings';

let pads = padsOf({pads: []});
const stopped = vi.fn();
const play = vi.fn((..._: unknown[]) => stopped);
const decode = vi.fn(async () => ({duration: 1}) as AudioBuffer);
let box: PadBox;
let grid: {everyMs: number; toBeatMs: number; toBarMs: number} | null;
beforeEach(() => {
  vi.useFakeTimers({now: 0});
  vi.clearAllMocks();
  pads = padsOf({pads: []});
  grid = {everyMs: 500, toBeatMs: 200, toBarMs: 1200};
  box = createPadBox({
    sampler: {rate: 8000, hold: (one) => ({duration: one.length / 8000}) as AudioBuffer, decode, play},
    clock: () => 5 + Date.now() / 1000,
    grid: () => grid,
    pads: () => pads,
    file: async (id) => (id === 'mine' ? new Blob(['x']) : undefined),
  });
});
afterEach(() => vi.useRealTimers());

test('a pad plays on the beat of the audio clock and its lamp follows', async () => {
  await box.hit(1);
  expect(play).toHaveBeenCalledWith(expect.anything(), 5.2, 0.7, false);
  expect(box.lamps.get().pads[1]).toBe('waiting');
  vi.advanceTimersByTime(250);
  expect(box.lamps.get().pads[1]).toBe('on');
  vi.advanceTimersByTime(500);
  expect(box.lamps.get().pads[1]).toBe('off');
});

test('a pad set to play at once does, and so does one without a beat', async () => {
  pads = padsOf({pads: setPad({pads: []}, 0, {onBeat: false})});
  await box.hit(0);
  expect(play.mock.lastCall![1]).toBe(5);
  grid = null;
  await box.hit(1);
  expect(play.mock.lastCall![1]).toBe(5);
});

test('a repeating pad goes on until it is pressed again', async () => {
  pads = padsOf({pads: setPad({pads: []}, 0, {play: 'repeat'})});
  await box.hit(0);
  vi.advanceTimersByTime(60_000);
  expect(box.lamps.get().pads[0]).toBe('on');
  await box.hit(0);
  expect(stopped.mock.lastCall![0]).toBeCloseTo(65.2);
  expect(play).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(250);
  expect(box.lamps.get().pads[0]).toBe('off');
});

test('pressing a pad twice does not pile up, and stop ends every sound', async () => {
  await box.hit(0);
  await box.hit(0);
  expect(stopped).toHaveBeenCalledTimes(1);
  await box.hit(1);
  box.stop();
  expect(stopped).toHaveBeenCalledTimes(3);
  expect(box.lamps.get().pads.every((lamp) => lamp === 'off')).toBe(true);
});

test('own sounds are read once, and a missing one says so', async () => {
  pads = padsOf({pads: setPad({pads: []}, 0, {sound: 'mine'})});
  expect(await box.hit(0)).toBe(true);
  await box.hit(0);
  expect(decode).toHaveBeenCalledTimes(1);
  pads = padsOf({pads: setPad({pads: []}, 0, {sound: 'lost'})});
  expect(await box.hit(0)).toBe(false);
});

test('the made sounds are never too loud and end in silence', () => {
  for (const name of Object.keys(MADE) as Made[]) {
    const sound = madeSound(name, 8000);
    expect(Math.max(...sound.map(Math.abs))).toBeGreaterThan(0.1);
    expect(Math.max(...sound.map(Math.abs))).toBeLessThan(0.8501);
    expect(Math.abs(sound[sound.length - 1])).toBeLessThan(0.01);
  }
});

test('damaged saved pads and tones become usable ones', () => {
  const [one] = padsOf({pads: [{name: 3, color: 'url(x)', volume: 99, play: 'x'} as never]});
  expect(one).toMatchObject({name: 'Boom', color: '#ff5d5d', volume: 1, play: 'once'});
  expect(equalOf({equal: {on: true, bands: ['a', 50, NaN] as never, preamp: -99}})).toMatchObject({bands: [0, 12, 0, 0, 0, 0, 0, 0, 0, 0], preamp: -12});
});
