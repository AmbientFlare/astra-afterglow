// @vitest-environment node
import {expect, test} from 'vitest';
import {beatFade, plainFade} from '../src/sound/mixPlan';
import {LOOK_RATE, shapeOf, type SongShape} from '../src/sound/shape';
import {createSettings, mostMix, SETTINGS_KEY} from '../src/store/settings';
import {fakeKv} from './fakes';

const shape = (everyMs: number, more: Partial<SongShape> = {}): SongShape => {
  const beat = {atMs: 0, everyMs};
  return {startMs: 0, endMs: 200_000, gaps: [], first: beat, last: beat, calmIn: 0, calmOut: 0, ...more};
};

test('songs on one beat mix longer when they leave room, and shorter when one must bend', () => {
  expect(beatFade(shape(500), shape(500))).toBe(8000);
  expect(beatFade(shape(500, {calmOut: 15_000}), shape(500))).toBe(15_000);
  expect(beatFade(shape(500), shape(500, {calmIn: 40_000}))).toBe(20_000);
  expect(beatFade(shape(500), shape(478, {calmIn: 40_000}))).toBe(10_000);
});

test('without a shared beat the mix follows how the old song ends', () => {
  expect(plainFade(shape(500), shape(400))).toBe(1000);
  expect(plainFade(shape(500), shape(400, {calmIn: 6000}))).toBe(3000);
  expect(plainFade(shape(500, {calmOut: 5000}), shape(400))).toBe(5000);
  expect(plainFade(shape(500, {calmOut: 30_000}), shape(400))).toBe(8000);
  expect(plainFade(null, shape(400))).toBe(5000);
});

test('hears how long a song builds up and winds down', () => {
  const seconds = 60;
  const sound = Float32Array.from({length: seconds * LOOK_RATE}, (_, i) => {
    const s = i / LOOK_RATE;
    const loud = s < 10 || s > 45 ? 0.15 : 0.5;
    return loud * Math.sin(2 * Math.PI * 220 * s);
  });
  const {calmIn, calmOut} = shapeOf(sound);
  expect(Math.abs(calmIn! - 10_000)).toBeLessThan(1000);
  expect(Math.abs(calmOut! - 15_000)).toBeLessThan(1000);
});

test('a length somebody picked before stays, and the untouched one becomes fitted', () => {
  const load = (crossfadeSec: number): ReturnType<typeof createSettings> => {
    const kv = fakeKv();
    kv.setItem(SETTINGS_KEY, JSON.stringify({crossfadeSec, since: 2}));
    return createSettings(kv);
  };
  expect(mostMix(load(12).get())).toBe(12);
  expect(mostMix(load(0).get())).toBe(0);
  expect(load(6).get().mixStyle).toBe('auto');
});
