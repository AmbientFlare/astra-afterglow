import {act, fireEvent, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {connectInput} from '../src/app/input';
import {moveInQueue} from '../src/app/queueMove';
import {fakeApp} from './fakeApp';
import {song} from './fakes';
import {app, click, show} from './screen';

const five = [1, 2, 3, 4, 5].map((n) => song(n));
const order = () => app.player.getState().queue.map((one) => one.song.title.slice(5)).join('');
const row = (n: number) => screen.getByRole('button', {name: `Song ${n}`}).closest('li')!;
const H = 50;

beforeEach(async () => {
  // Rows of 50 px, one under the other.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = this.tagName === 'LI' ? [...this.parentElement!.children].indexOf(this) : 0;
    return {top: at * H, bottom: at * H + H, left: 0, right: 100, width: 100, height: H, x: 0, y: at * H} as DOMRect;
  });
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  show(await fakeApp());
  app.settings.set({whenQueueEnds: 'stop'});
  act(() => app.player.play(five, {context: {type: 'songs', name: 'x'}}));
  click('Psychedelic DJ');
});
afterEach(() => vi.restoreAllMocks());

const drag = (n: number, by: number, end: 'up' | 'escape' = 'up', pointerType = 'mouse') => {
  const li = row(n), list = li.parentElement!;
  const y = 1000;
  fireEvent.pointerDown(screen.getByRole('button', {name: `Song ${n}`}), {button: 0, buttons: 1, clientY: y, pointerType});
  fireEvent.pointerMove(list, {buttons: 1, clientY: y + by / 2});
  fireEvent.pointerMove(list, {buttons: 1, clientY: y + by});
  if (end === 'escape') fireEvent.keyDown(window, {key: 'Escape'});
  fireEvent.pointerUp(list, {clientY: y + by});
};

test('a song is dragged down, up, and never over the playing one', () => {
  drag(2, 2 * H);
  expect(order()).toBe('13425');
  drag(5, -3 * H);
  expect(order()).toBe('15342');
  drag(2, -20 * H);
  expect(order()).toBe('12534');
  drag(1, 2 * H);
  expect(order()).toBe('12534');
  expect(app.player.getState()).toMatchObject({index: 0});
});
test('Escape, a small slip and a finger on the title leave the queue alone', () => {
  drag(2, 2 * H, 'escape');
  drag(3, 4);
  drag(3, H, 'up', 'touch');
  expect(order()).toBe('12345');
  expect(app.view.get().stack.at(-1)).toEqual({name: 'event'});
});
test('one click or the end of a drag never changes the song, a double-click does', () => {
  drag(3, H);
  fireEvent.click(screen.getByRole('button', {name: 'Song 3'}), {detail: 1});
  fireEvent.click(screen.getByRole('button', {name: 'Song 3'}), {detail: 1});
  expect(app.player.getState().index).toBe(0);
  fireEvent.click(screen.getByRole('button', {name: 'Song 3'}), {detail: 2});
  expect(app.player.getState().queue[app.player.getState().index].song.title).toBe('Song 3');
});
test('the first click after a drag still counts', async () => {
  drag(2, H);
  await new Promise((r) => setTimeout(r, 5));
  click('Remove Song 4');
  expect(order()).toBe('1325');
});
test('with keys: choose the grip, go down, choose again', () => {
  const off = connectInput(window, app);
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, {key});
  click('Move Song 2');
  press('ArrowDown'); press('ArrowDown');
  expect(order()).toBe('13425');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Move Song 2');
  click('Move Song 2');
  press('ArrowDown');
  expect(order()).toBe('13425');
  off();
});
test('every move gives the order a plain list would', () => {
  for (let at = 1; at < 5; at++) for (let to = 1; to < 5; to++) {
    act(() => app.player.play(five, {context: {type: 'songs', name: 'x'}}));
    const want = ['1', '2', '3', '4', '5'];
    want.splice(to, 0, ...want.splice(at, 1));
    act(() => moveInQueue(app.player, app.player.getState().queue[at].key, to));
    expect(order()).toBe(want.join(''));
  }
});
test('desk: a search is still there after looking at another part', () => {
  fireEvent.change(screen.getByLabelText('Find a song to add'), {target: {value: 'sky'}});
  click('Visuals');
  expect(screen.queryByRole('heading', {name: 'Load a playlist'})).toBeNull();
  click('Music');
  expect(screen.getByLabelText<HTMLInputElement>('Find a song to add').value).toBe('sky');
});
