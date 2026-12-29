import {describe, expect, it} from 'vitest';
import {PlatterCore} from '../src/sound/platterCore';

const RATE = 44_100;
/** Each sample says where it is, so what is heard tells the place. */
const ramp = (n: number): Int16Array => Int16Array.from({length: n}, (_, i) => i % 30_000);
const tone = (hz: number, s: number): Int16Array =>
  Int16Array.from({length: s * RATE}, (_, i) => 16_000 * Math.sin((2 * Math.PI * hz * i) / RATE));
const run = (core: PlatterCore, n: number): Float32Array => {
  const [l, r] = [new Float32Array(n), new Float32Array(n)];
  core.render(l, r);
  return l;
};
const made = (part: Int16Array): PlatterCore => {
  const core = new PlatterCore(RATE);
  core.load([part], RATE);
  return core;
};
const crossings = (heard: Float32Array): number => heard.reduce((n, v, i) => n + (i > 0 && heard[i - 1] < 0 && v >= 0 ? 1 : 0), 0);

describe('the platter', () => {
  it('is silent until it is started, and plays sample for sample', () => {
    const core = made(ramp(20_000));
    expect(Math.max(...run(core, 128))).toBe(0);
    core.play();
    const heard = run(core, 1000);
    expect(core.pos).toBe(1000);
    expect(heard[900]).toBeCloseTo(900 / 32768, 5);
  });

  it('goes round in a loop without losing a sample, for as long as it takes', () => {
    const core = made(ramp(20_000));
    core.seek(1000);
    core.loop = {from: 1000, to: 3000};
    core.play();
    run(core, 2000 * 40 + 700);
    expect(core.pos).toBeCloseTo(1700, 3);
    core.loop = null;
    run(core, 2000);
    expect(core.pos).toBeCloseTo(3700, 3);
  });

  it('carries on from a loop that was made shorter, as real decks do', () => {
    const core = made(ramp(20_000));
    core.seek(1000);
    core.loop = {from: 1000, to: 5000};
    core.play();
    run(core, 500);
    core.loop = {from: 1000, to: 2000};
    run(core, 3000);
    core.loop = null;
    run(core, 1000);
    expect(core.pos).toBeCloseTo(2500, 3);
  });

  it('lets go of a loop when it jumps out of it', () => {
    const core = made(ramp(20_000));
    core.seek(1000);
    core.loop = {from: 1000, to: 5000};
    core.seek(9000);
    expect(core.loop).toBeNull();
  });

  it('follows the hand both ways and spins on afterwards', () => {
    const core = made(tone(220, 2));
    core.seek(20_000);
    core.play();
    core.grab();
    core.move(-4000);
    run(core, RATE / 4);
    expect(core.pos).toBeCloseTo(16_000, -1);
    const still = run(core, 2000);
    expect(Math.max(...still.map(Math.abs))).toBeLessThan(0.02);
    core.drop();
    run(core, RATE / 2);
    expect(core.pos).toBeGreaterThan(16_000 + RATE / 2 - 3000);
  });

  it('changes the speed, and the pitch only when asked', () => {
    const second = (keep: boolean): {pos: number; hz: number} => {
      const core = made(tone(400, 4));
      core.keep = keep;
      core.rate = 1.1;
      core.play();
      const heard = run(core, RATE);
      return {pos: core.pos / RATE, hz: crossings(heard)};
    };
    expect(second(false).pos).toBeCloseTo(1.1, 2);
    expect(second(false).hz).toBeCloseTo(440, -1);
    expect(second(true).pos).toBeCloseTo(1.1, 2);
    expect(Math.abs(second(true).hz - 400)).toBeLessThan(5);
  });

  it('says when the song ran out', () => {
    const core = made(ramp(500));
    core.play();
    run(core, 1000);
    expect([core.ended, core.playing]).toEqual([true, false]);
  });

  it('jumps without a click', () => {
    const core = made(tone(100, 2));
    core.play();
    run(core, 1000);
    core.seek(40_110);
    const heard = run(core, 1000);
    const steps = heard.slice(1).map((v, i) => Math.abs(v - heard[i]));
    expect(Math.max(...steps)).toBeLessThan(0.03);
  });

  it('moves the notes and leaves the speed alone', () => {
    const core = made(tone(440, 3));
    core.tone = 2;
    core.play();
    const heard = run(core, 2 * RATE);
    expect(core.pos).toBeCloseTo(2 * RATE, -2);
    expect(crossings(heard) / 2).toBeGreaterThan(850);
    expect(crossings(heard) / 2).toBeLessThan(910);
  });
});
