import {fireEvent, screen} from '@testing-library/react';
import {beforeEach, expect, test, vi} from 'vitest';
import type {App, Dj} from '../src/app/app';
import {DJ_ACTIONS, keysOf, setKey} from '../src/app/djActions';
import {connectInput} from '../src/app/input';
import {createStore} from '../src/store/store';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {show} from './screen';

const off = {bass: 'off', echo: 'off', sweep: 'off', build: 'off', space: 'off', flanger: 'off', phaser: 'off', mix: 'off', loop: 'off'} as const;
let app: App;
let dj: {[K in keyof Dj]: Dj[K]};
beforeEach(async () => {
  dj = {
    state: createStore({...off}) as Dj['state'],
    press: vi.fn(), mixNow: vi.fn(() => false), loop: vi.fn(async () => false), reset: vi.fn(),
    resize: vi.fn(async () => true), loopIn: vi.fn(() => true), loopOut: vi.fn(async () => true),
    looping: createStore<{beats: number | null; marked: boolean}>({beats: null, marked: false}),
    pads: {lamps: createStore({pads: Array(8).fill('off')}) as Dj['pads']['lamps'], hit: vi.fn(async () => true), stop: vi.fn()},
  };
  app = await fakeApp();
  app.dj = dj;
  return connectInput(window, app, () => []);
});
const key = (k: string, on: Element | Window = window): boolean => fireEvent.keyDown(on, {key: k});

test('the keys work on the DJ page and nowhere else', () => {
  key('q');
  expect(dj.pads.hit).not.toHaveBeenCalled();
  app.go({name: 'event'});
  key('w');
  key('Z');
  expect(dj.pads.hit).toHaveBeenCalledWith(1);
  expect(dj.press).toHaveBeenCalledWith('bass');
  key('x');
  expect(app.view.get().notice).toMatch(/no next song/);
});

test('typing, menus and held keys are left alone', () => {
  app.go({name: 'event'});
  const box = document.body.appendChild(document.createElement('input'));
  key('q', box);
  box.remove();
  fireEvent.keyDown(window, {key: 'q', repeat: true});
  fireEvent.keyDown(window, {key: 'q', ctrlKey: true});
  app.view.set({menu: 'help'});
  key('q');
  expect(dj.pads.hit).not.toHaveBeenCalled();
});

test('no key comes with two jobs', () => {
  const keys = DJ_ACTIONS.map((one) => one.key).filter((k) => k !== '');
  expect(new Set(keys).size).toBe(keys.length);
  for (const one of DJ_ACTIONS) if (one.key !== '') expect(setKey(app, one.id, one.key)).toBe(true);
});

test('a new key takes over from the old one, but not from the player', () => {
  expect(setKey(app, 'mix', 'q')).toBe(true);
  expect(keysOf(app)).toMatchObject({mix: 'q', pad1: ''});
  expect(setKey(app, 'mix', 'b')).toBe(false);
  expect(setKey(app, 'mix', '5')).toBe(false);
  expect(keysOf(app).mix).toBe('q');
});

test('the Perform tab presses, shows what is on and changes a pad', async () => {
  app.player.play(songs, {context: {type: 'songs', title: ''} as never});
  app.go({name: 'event'});
  show(app);
  fireEvent.click(screen.getByRole('button', {name: 'Perform'}));
  // It is off until the song has started.
  await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', {name: 'Bass cut'}).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', {name: 'Bass cut'}));
  expect(dj.press).toHaveBeenCalledWith('bass');
  dj.state.set({bass: 'on'});
  expect((await screen.findByRole('button', {name: /Bass back/})).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', {name: 'Horn'}));
  expect(dj.pads.hit).toHaveBeenCalledWith(4);
  fireEvent.change(screen.getByLabelText('Sounds like'), {target: {value: 'More bass'}});
  expect(app.settings.get().equal).toMatchObject({on: true, preamp: -4});
  fireEvent.click(screen.getByRole('button', {name: 'Reset sound'}));
  expect(dj.reset).toHaveBeenCalled();
  expect(dj.pads.stop).toHaveBeenCalled();
});
