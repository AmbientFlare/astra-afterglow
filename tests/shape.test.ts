// @vitest-environment node
import {expect, test} from 'vitest';
import {planMix} from '../src/sound/mixPlan';
import {LOOK_RATE, shapeOf, type SongShape} from '../src/sound/shape';

/** Drums: a kick on every beat, harder on the first of four, and hats between. */
function drums(bpm: number, o: {silenceMs?: number; seconds?: number; wander?: number} = {}): Float32Array {
  const {silenceMs = 0, seconds = 90, wander = 0} = o;
  const out = new Float32Array(Math.round((seconds + (silenceMs * 2) / 1000) * LOOK_RATE));
  let seed = 1;
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hit = (ms: number, loud: number, tone: number, ms60: number): void => {
    const at = Math.round((ms / 1000) * LOOK_RATE);
    for (let i = 0; i < LOOK_RATE * 0.15 && at + i < out.length; i++) {
      const t = i / LOOK_RATE;
      out[at + i] += loud * Math.exp((-t * 1000) / ms60) * (tone > 0 ? Math.sin(2 * Math.PI * tone * t) : noise());
    }
  };
  const every = 60_000 / bpm;
  let ms = silenceMs;
  for (let n = 0; ms < silenceMs + seconds * 1000 - 100; n++) {
    hit(ms, n % 4 === 0 ? 0.9 : 0.5, 60, 60);
    hit(ms + every / 2, 0.15, 0, 20);
    ms += every * (1 + wander * noise());
  }
  return out;
}

test.each([84, 100, 120, 127.3, 174])('finds the beat at %d a minute', (bpm) => {
  const {first, last} = shapeOf(drums(bpm, {silenceMs: 700}));
  const every = 60_000 / bpm;
  for (const beat of [first!, last!]) {
    const times = Math.round(Math.log2(beat.everyMs / every));
    expect(beat.everyMs / 2 ** times).toBeCloseTo(every, 0);
    const off = (((beat.atMs - 700) / every) % 1 + 1) % 1;
    expect(Math.min(off, 1 - off) * every).toBeLessThan(25);
  }
});

test('knows the first beat of the bar and where the silence is', () => {
  const {startMs, endMs, first} = shapeOf(drums(120, {silenceMs: 2000}));
  expect(Math.abs(startMs - 2000)).toBeLessThan(100);
  expect(Math.abs(endMs - 92_000)).toBeLessThan(700);
  const inBar = (((first!.atMs - 2000) % 2000) + 2000) % 2000;
  expect(Math.min(inBar, 2000 - inBar)).toBeLessThan(25);
});

test('says so when there is no steady beat', () => {
  expect(shapeOf(new Float32Array(LOOK_RATE * 40)).first).toBe(null);
  const hiss = Float32Array.from({length: LOOK_RATE * 60}, () => Math.random() - 0.5);
  expect(shapeOf(hiss)).toMatchObject({first: null, last: null});
  expect(shapeOf(drums(120, {wander: 0.12})).first).toBe(null);
});

const shape = (everyMs: number, more: Partial<SongShape> = {}): SongShape => {
  const beat = {atMs: 1000, everyMs};
  return {startMs: 0, endMs: 200_000, gaps: [], first: beat, last: beat, ...more};
};

test('plans whole bars that end with the music', () => {
  const plan = planMix(shape(500), shape(480), 12_000)!;
  expect(plan).toMatchObject({fadeMs: 12_000, rate: 0.96});
  expect((plan.outMs - 1000) % 2000).toBe(0);
  expect((plan.inMs - 1000) % 1920).toBe(0);
  expect(plan.outMs + plan.fadeMs).toBeLessThanOrEqual(200_000);
  expect(plan.outMs + plan.fadeMs).toBeGreaterThan(198_000);
});

test('half speed still fits, and speeds too far apart do not', () => {
  expect(planMix(shape(350), shape(700), 12_000)!.rate).toBe(1);
  expect(planMix(shape(500), shape(420), 12_000)).toBe(null);
  expect(planMix(shape(500, {last: null}), shape(500), 12_000)).toBe(null);
});

/** Music with its loudness set by `at`, in seconds. */
const louder = (seconds: number, at: (s: number) => number): Float32Array =>
  Float32Array.from({length: seconds * LOOK_RATE}, (_, i) => Math.sin(i * 0.3) * 0.5 * at(i / LOOK_RATE));

test('a long fade-out ends when it is well down, a quiet last part does not', () => {
  const fades = shapeOf(louder(100, (s) => (s < 70 ? 1 : 10 ** (-(s - 70) / 10))));
  expect(fades.endMs / 1000).toBeGreaterThan(74);
  expect(fades.endMs / 1000).toBeLessThan(78);
  const quiet = shapeOf(louder(100, (s) => (s < 70 ? 1 : 0.18)));
  expect(quiet.endMs).toBeGreaterThan(99_000);
  expect(quiet.gaps).toEqual([]);
});

test('finds dead air at both ends and a long hole, but not a short pause', () => {
  const on = (s: number): number => (s < 2 || (s > 20 && s < 22) || (s > 40 && s < 60) || s > 80 ? 0 : 1);
  const {gaps} = shapeOf(louder(105, on));
  expect(gaps.map((one) => [Math.round(one.fromMs / 1000), Math.round(one.toMs / 1000)])).toEqual([[0, 2], [40, 60], [80, 105]]);
});
