import {expect, test} from 'vitest';
import type {ShowState} from '../src/contracts';
import {controlLink, showLink, type Channel} from '../src/link/link';

function pair(): [Channel, Channel] {
  const make = (): Channel => ({onmessage: null, postMessage() {}, close() {}});
  const a = make(), b = make();
  a.postMessage = (data) => b.onmessage?.({data: structuredClone(data)} as MessageEvent);
  b.postMessage = (data) => a.onmessage?.({data: structuredClone(data)} as MessageEvent);
  return [a, b];
}
const state: ShowState = {visual: 'melt', knobs: [0.5, 0.5, 0.5, 0.5], light: 'dim', feel: 'normal', black: true, playing: true, pictures: []};

test('a show window that opens, or reopens, gets the state at once, blackout included', () => {
  const [a, b] = pair(), got: ShowState[] = [], open: boolean[] = [];
  controlLink(a, {state: () => state, command() {}, problem() {}, open: (is) => open.push(is)});
  const show = showLink(b, {state: (s) => got.push(s)});
  expect(got).toEqual([state]);
  show.close();
  expect(open).toEqual([true, false]);
});
test('changes go to the show; commands and problems come back', () => {
  const [a, b] = pair(), got: ShowState[] = [], commands: string[] = [], problems: string[] = [];
  let now = state;
  const control = controlLink(a, {state: () => now, command: (c) => commands.push(c.name), problem: (m) => problems.push(m), open() {}});
  const show = showLink(b, {state: (s) => got.push(s)});
  now = {...state, black: false};
  control.push();
  show.command({name: 'blackout'});
  show.problem('This picture would not open.');
  expect(got[1].black).toBe(false);
  expect(commands).toEqual(['blackout']);
  expect(problems).toEqual(['This picture would not open.']);
});
