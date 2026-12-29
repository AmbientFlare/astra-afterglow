import {beforeEach, expect, test} from 'vitest';
import {createKeyboard} from '../src/commands/keyboard';
import type {Command} from '../src/contracts';

let log: string[] = [];
let sent: Command[] = [];
const keys = createKeyboard(
  {press: (b) => void log.push(`+${b}`), release: (b) => void log.push(`-${b}`), reset() {}},
  (c) => sent.push(c),
);
const down = (key: string, o: KeyboardEventInit = {}, on: HTMLElement = document.body) => {
  const e = new KeyboardEvent('keydown', {key, ...o});
  Object.defineProperty(e, 'target', {value: on});
  return keys.down(e);
};
const up = (key: string) => keys.up(new KeyboardEvent('keyup', {key}));
beforeEach(() => {
  log = [];
  sent = [];
});

test('a held key we use returns true but sends nothing', () => {
  expect(down('Enter', {repeat: true})).toBe(true);
  expect(down('b', {repeat: true})).toBe(true);
  expect(down('f', {repeat: true})).toBe(true);
  expect(down('5', {repeat: true})).toBe(true);
  expect(down('/', {repeat: true})).toBe(true);
  expect(down('PageUp', {repeat: true})).toBe(true);
  expect(log).toEqual([]);
  expect(sent).toEqual([]);
});
test('a held arrow still acts; unused, shortcut and typed repeats stay false', () => {
  expect(down('ArrowUp', {repeat: true})).toBe(true);
  expect(log).toEqual(['+up']);
  log = [];
  expect(down('q', {repeat: true})).toBe(false);
  expect(down('f', {ctrlKey: true, repeat: true})).toBe(false);
  expect(down('b', {repeat: true}, document.createElement('input'))).toBe(false);
  expect(log).toEqual([]);
  expect(sent).toEqual([]);
});
test('single-letter keys work with Caps Lock on', () => {
  expect(down('B')).toBe(true);
  expect(down('F')).toBe(true);
  expect(down('M')).toBe(true);
  expect(log).toEqual(['+blackout', '+fullscreen', '+menu']);
  expect(sent).toEqual([]);
  up('B');
  up('F');
  up('M');
  expect(log).toEqual(['+blackout', '+fullscreen', '+menu', '-blackout', '-fullscreen', '-menu']);
});