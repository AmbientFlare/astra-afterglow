import {beforeEach, expect, test} from 'vitest';
import {createKeyboard} from '../src/commands/keyboard';
import type {Command} from '../src/contracts';

let log: string[] = [], sent: Command[] = [];
const keys = createKeyboard(
  {press: (b) => void log.push(`+${b}`), release: (b) => void log.push(`-${b}`), reset() {}},
  (c) => sent.push(c),
);
const down = (key: string, o: KeyboardEventInit = {}, on: HTMLElement = document.body) => {
  const e = new KeyboardEvent('keydown', {key, ...o});
  Object.defineProperty(e, 'target', {value: on});
  return keys.down(e);
};
beforeEach(() => { log = []; sent = []; });

test('every key in the design is mapped', () => {
  const map: Array<[string, string]> = [
    ['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['ArrowUp', 'up'], ['ArrowDown', 'down'], ['Enter', 'ok'],
    ['m', 'menu'], ['M', 'menu'], ['ContextMenu', 'menu'], ['Backspace', 'back'], ['Escape', 'back'], ['BrowserBack', 'back'],
    [' ', 'playPause'], ['MediaPlayPause', 'playPause'], [',', 'prev'], ['.', 'next'],
    ['MediaRewind', 'prev'], ['MediaFastForward', 'next'], ['b', 'blackout'], ['f', 'fullscreen'],
  ];
  for (const [key] of map) expect(down(key)).toBe(true);
  expect(log).toEqual(map.map(([, b]) => `+${b}`));
});
test('numbers pick a visual, and the other direct keys', () => {
  ['1', '9', '0', '/', '?', 'PageUp', 'PageDown'].forEach((k) => down(k));
  expect(sent).toEqual([
    {name: 'pickVisual', index: 0}, {name: 'pickVisual', index: 8}, {name: 'pickVisual', index: 9},
    {name: 'search'}, {name: 'help'}, {name: 'visualPrev'}, {name: 'visualNext'},
  ]);
});
test('typing in a box is left alone, except Escape', () => {
  const box = document.createElement('input');
  expect(down('b', {}, box)).toBe(false);
  expect(down('Backspace', {}, box)).toBe(false);
  expect(down('Escape', {}, box)).toBe(true);
  expect(log).toEqual(['+back']);
});
test('browser shortcuts and unknown keys are left alone', () => {
  expect(down('f', {ctrlKey: true})).toBe(false);
  expect(down('ArrowLeft', {altKey: true})).toBe(false);
  expect(down('q')).toBe(false);
  expect(log).toEqual([]);
});
test('a held key repeats only for arrows', () => {
  down('b', {repeat: true}); down('Enter', {repeat: true}); down('5', {repeat: true}); down('ArrowUp', {repeat: true});
  expect(log).toEqual(['+up']);
  expect(sent).toEqual([]);
});
test('letting go releases the button', () => {
  keys.up(new KeyboardEvent('keyup', {key: 'Enter'}));
  expect(log).toEqual(['-ok']);
});
