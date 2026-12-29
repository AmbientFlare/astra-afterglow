import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createPresses} from '../src/commands/presses';
import type {Mode} from '../src/contracts';

let mode: Mode = 'player', sent: string[] = [];
const make = () => createPresses(() => mode, (c) => sent.push(c.name));
beforeEach(() => { vi.useFakeTimers(); mode = 'player'; sent = []; });
afterEach(() => vi.useRealTimers());

test('arrows change visual and light on the player, and move while browsing', () => {
  const p = make();
  (['left', 'right', 'up', 'down'] as const).forEach((b) => p.press(b));
  mode = 'browse';
  (['left', 'right', 'up', 'down'] as const).forEach((b) => p.press(b));
  expect(sent).toEqual(['visualPrev', 'visualNext', 'lightUp', 'lightDown', 'focusLeft', 'focusRight', 'focusUp', 'focusDown']);
});
test('simple buttons act on press', () => {
  const p = make();
  (['menu', 'back', 'playPause', 'blackout', 'fullscreen'] as const).forEach((b) => { p.press(b); p.release(b); });
  expect(sent).toEqual(['visualOptions', 'back', 'toggle', 'blackout', 'fullscreen']);
});
test('ok: a tap chooses on release, a hold opens song options once', () => {
  const p = make();
  p.press('ok');
  expect(sent).toEqual([]);
  p.release('ok');
  expect(sent).toEqual(['choose']);
  p.press('ok'); vi.advanceTimersByTime(3000); p.release('ok');
  expect(sent).toEqual(['choose', 'songOptions']);
});
test('next: a tap changes song, a hold scrubs every 220 ms until released', () => {
  const p = make();
  p.press('next'); vi.advanceTimersByTime(549); p.release('next');
  expect(sent).toEqual(['songNext']);
  sent = [];
  p.press('next'); vi.advanceTimersByTime(550 + 220 * 2); p.release('next'); vi.advanceTimersByTime(5000);
  expect(sent).toEqual(['scrubForward', 'scrubForward', 'scrubForward']);
});
test('reset stops a held button without sending anything', () => {
  const p = make();
  p.press('prev'); vi.advanceTimersByTime(600);
  sent = [];
  p.reset(); vi.advanceTimersByTime(5000); p.release('prev');
  expect(sent).toEqual([]);
});
