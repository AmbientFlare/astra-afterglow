import type {Beat} from './shape';

/** Songs further apart than this do not get in step: it would sound wrong. */
export const MOST_SYNC = 0.16;

/** How loud each deck is at a place of the fader, 0 = left, 1 = right. Together they always sound the same. */
export const faderLoud = (at: number): [number, number] => [Math.cos((at * Math.PI) / 2), Math.sin((at * Math.PI) / 2)];

const phase = (ms: number, beat: Beat, beats: number): number => {
  const every = beat.everyMs * beats;
  return ((((ms - beat.atMs) % every) + every) % every) / every;
};

/** Where the other song has to be, near `ms`, to sit in the same spot of the beat (or of the bar, with 4). */
export function inStep(oldMs: number, old: Beat, ms: number, next: Beat, beats: number): number {
  let off = phase(oldMs, old, beats) - phase(ms, next, beats);
  if (off > 0.5) off -= 1;
  if (off < -0.5) off += 1;
  const to = ms + off * next.everyMs * beats;
  return to < 0 ? to + next.everyMs * beats : to;
}
