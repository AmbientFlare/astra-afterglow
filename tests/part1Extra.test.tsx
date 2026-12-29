import {act, fireEvent, render, screen} from '@testing-library/react';
import {expect, test, vi} from 'vitest';
import {AppContext} from '../src/app/context';
import {connectShow, GONE_MS, HELLO_MS} from '../src/app/control';
import {moveInQueue} from '../src/app/queueMove';
import {connectShowWindow} from '../src/app/showWindow';
import {startSaving} from '../src/app/saving';
import type {ShowState} from '../src/contracts';
import type {Channel} from '../src/link/link';
import {EventPage} from '../src/screens/EventPage';
import {currentLine} from '../src/screens/Lyrics';
import {HIDE_MS} from '../src/screens/PlayerPage';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {app, click, show} from './screen';

const context = {type: 'songs' as const, name: 'x'};
const titles = () => app.player.getState().queue.map((q) => q.song.title);

function pair(): [Channel, Channel] {
  const make = (): Channel => ({onmessage: null, postMessage() {}, close() {}});
  const a = make(), b = make();
  a.postMessage = (data) => b.onmessage?.({data: structuredClone(data)} as MessageEvent);
  b.postMessage = (data) => a.onmessage?.({data: structuredClone(data)} as MessageEvent);
  return [a, b];
}

test('queue: a waiting song moves, the playing song does not', async () => {
  show(await fakeApp());
  act(() => app.player.play(songs, {context}));
  act(() => app.view.set({menu: 'queue'}));
  act(() => app.moveInQueue(app.player.getState().queue[2].key, 1));
  expect(titles()).toEqual(['Song 1', 'Song 3', 'Song 2']);
  expect(app.player.getState()).toMatchObject({index: 0});
  expect(screen.queryByRole('button', {name: 'Move Song 1'})).toBeNull();
  act(() => moveInQueue(app.player, app.player.getState().queue[0].key, 1));
  expect(titles()).toEqual(['Song 1', 'Song 3', 'Song 2']);
});

test('player: controls hide after a while, and stay while paused', async () => {
  show(await fakeApp());
  act(() => { app.player.play(songs, {context}); app.go({name: 'player'}); });
  vi.useFakeTimers();
  const asleep = () => document.querySelector('.asleep') !== null;
  fireEvent.mouseMove(window);
  act(() => { vi.advanceTimersByTime(HIDE_MS + 100); });
  expect(asleep()).toBe(true);
  fireEvent.keyDown(window, {key: 'x'});
  expect(asleep()).toBe(true);
  fireEvent.keyDown(window, {key: 'Tab'});
  expect(asleep()).toBe(false);
  act(() => app.player.pause());
  act(() => { vi.advanceTimersByTime(HIDE_MS * 2); });
  expect(asleep()).toBe(false);
  vi.useRealTimers();
});

test('lyrics: the current line is the last one that started', () => {
  const lines = [{atMs: 1000, text: 'a'}, {atMs: 5000, text: 'b'}];
  expect([0, 1000, 4999, 5000].map((at) => currentLine(lines, at))).toEqual([-1, 0, 0, 1]);
  expect(currentLine([{text: 'a'}], 9000)).toBe(-1);
});

test('event: a save goes on, and its result is there, after leaving the page', async () => {
  const a = await fakeApp();
  const saved = {id: 'srv1/pl1', serverId: 'srv1', name: 'Party', songs, failed: [], savedAt: 1};
  let finish = (): void => undefined;
  a.saveForEvent = (_p, on) => new Promise((r) => { finish = () => { on({done: 3, total: 3, failed: 0}); r(saved); }; });
  a.view.set({djTab: 'ready'});
  const page = render(<AppContext.Provider value={a}><EventPage /></AppContext.Provider>);
  fireEvent.click(await screen.findByRole('button', {name: 'Save Party'}));
  page.unmount();
  finish();
  await new Promise((r) => setTimeout(r, 0));
  render(<AppContext.Provider value={a}><EventPage /></AppContext.Provider>);
  await screen.findByRole('button', {name: 'Play Party'});
  screen.getByText('Saved for tonight: 3 of 3');
});

test('event: a save that fails says so, and another can start', async () => {
  const a = await fakeApp();
  a.saveForEvent = async () => { throw new TypeError('x is undefined'); };
  show(a); click('Psychedelic DJ'); click('Get ready');
  await act(() => startSaving(a, {id: 'pl1', name: 'Party', songCount: 3, editable: true}));
  screen.getByText('This playlist could not be saved.');
  expect(screen.getByRole<HTMLButtonElement>('button', {name: 'Save Party'}).disabled).toBe(false);
});

test('event: removing a saved playlist asks first', async () => {
  const a = await fakeApp();
  a.saver.list = async () => [{id: 'srv1/pl1', serverId: 'srv1', name: 'Party', songs, failed: [], savedAt: 1}];
  const remove = vi.spyOn(a.saver, 'remove');
  show(a); click('Psychedelic DJ'); click('Get ready');
  fireEvent.click(await screen.findByRole('button', {name: 'Remove Party'}));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: 'Yes, remove it'}));
  expect(remove).toHaveBeenCalledWith('srv1/pl1');
});

test('the two windows: keys on the show work, menus open in the control window, a crash is noticed', async () => {
  const a = await fakeApp();
  vi.useFakeTimers();
  const [control, wall] = pair(), drawn: ShowState[] = [];
  const endControl = connectShow(a, control);
  const endShow = connectShowWindow(window, wall, (state) => drawn.push(state));
  expect(a.view.get().showOpen).toBe(true);
  fireEvent.keyDown(window, {key: 'b'});
  expect(drawn.at(-1)!.black).toBe(true);
  fireEvent.keyDown(window, {key: 'm'});
  expect(a.view.get().menu).toBe('visual');
  // The show window crashes: no goodbye, just silence.
  control.onmessage = ((real) => (e: MessageEvent) => { if (alive) real?.(e); })(control.onmessage);
  let alive = true;
  vi.advanceTimersByTime(GONE_MS + HELLO_MS * 2);
  expect(a.view.get().showOpen).toBe(true);
  alive = false;
  vi.advanceTimersByTime(GONE_MS + HELLO_MS * 2);
  expect(a.view.get().showOpen).toBe(false);
  endShow(); endControl();
  vi.useRealTimers();
});
