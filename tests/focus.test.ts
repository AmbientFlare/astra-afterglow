import {expect, test} from 'vitest';
import {pickNext, type Box} from '../src/app/focus';

const box = (left: number, top: number): Box => ({left, top, width: 100, height: 100});
// 0 1 2
// 3   4
const grid = [box(0, 0), box(120, 0), box(240, 0), box(0, 120), box(240, 120)];
test('moves to the nearest item in that direction', () => {
  expect(pickNext(box(120, 0), grid, 'right')).toBe(2);
  expect(pickNext(box(120, 0), grid, 'left')).toBe(0);
  expect(pickNext(box(0, 0), grid, 'down')).toBe(3);
  expect(pickNext(box(240, 120), grid, 'up')).toBe(2);
});
test('stays put at an edge', () => {
  expect(pickNext(box(240, 0), grid, 'right')).toBe(-1);
  expect(pickNext(box(0, 0), [], 'down')).toBe(-1);
});
