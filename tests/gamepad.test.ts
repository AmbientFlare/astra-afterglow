import {beforeEach, expect, test} from 'vitest';
import {createGamepads, type Pad} from '../src/commands/gamepad';

let log: string[] = [], pads: Array<Pad | null> = [], focused = true;
const pad = (...pressed: number[]): Pad => ({index: 0, connected: true, buttons: Array.from({length: 17}, (_, i) => ({pressed: pressed.includes(i)}))});
const make = () => createGamepads(
  {press: (b) => void log.push(`+${b}`), release: (b) => void log.push(`-${b}`), reset: () => void log.push('reset')},
  () => pads, () => focused,
);
beforeEach(() => { log = []; pads = [pad()]; focused = true; });

test('every button in the design is mapped, and acts once per press', () => {
  const map: Array<[number, string]> = [[0, 'ok'], [1, 'back'], [2, 'playPause'], [3, 'menu'], [4, 'prev'], [5, 'next'],
    [8, 'blackout'], [9, 'fullscreen'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];
  const g = make(); g.poll();
  for (const [i, name] of map) {
    log = [];
    pads = [pad(i)]; g.poll(); g.poll();
    pads = [pad()]; g.poll();
    expect(log).toEqual([`+${name}`, `-${name}`]);
  }
});
test('unplugging the controller lets go without acting', () => {
  const g = make(); g.poll();
  pads = [pad(5)]; g.poll();
  pads = [null]; g.poll();
  expect(log).toEqual(['+next', 'reset']);
});
test('nothing happens while the window is not in front, or for a button already down on return', () => {
  const g = make(); g.poll();
  focused = false; pads = [pad(8)]; g.poll();
  focused = true; g.poll();
  expect(log).toEqual(['reset']);
});
