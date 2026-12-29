import {fireEvent, screen, within} from '@testing-library/react';
import {beforeEach, expect, test, vi} from 'vitest';
import type {App, Dj} from '../src/app/app';
import {grab, hitGrab} from '../src/app/djActions';
import type {Grab, GrabBox} from '../src/sound/grabBox';
import {EFFECTS} from '../src/sound/rack';
import {createStore} from '../src/store/store';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {show} from './screen';

const piece = {slot: 0, name: 'Teardrop 32', color: '#ff5d5d', volume: 0.9, how: 'over', beats: 32, everyMs: 780, phase: 0, gain: 1, wav: new Blob()} as Grab;
let app: App;
let box: {[K in keyof GrabBox]: GrabBox[K]};
beforeEach(async () => {
  app = await fakeApp();
  const lamps = (): never => createStore({pads: Array(8).fill('off')}) as never;
  box = {
    lamps: lamps(), list: createStore<{grabs: Array<Grab | null>}>({grabs: [piece, ...Array<null>(7).fill(null)]}),
    grab: vi.fn(async () => ({slot: 1, beats: 32, less: false, saved: true})), hit: vi.fn(async () => true),
    change: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), stop: vi.fn(),
  };
  app.dj = {
    state: createStore(Object.fromEntries([...EFFECTS, 'mix', 'loop'].map((one) => [one, 'off']))) as unknown as Dj['state'],
    press: vi.fn(), mixNow: vi.fn(() => true), loop: vi.fn(async () => true), reset: vi.fn(), resize: vi.fn(async () => true),
    loopIn: vi.fn(() => true), loopOut: vi.fn(async () => true), looping: createStore<{beats: number | null; marked: boolean}>({beats: null, marked: false}),
    pads: {lamps: lamps(), hit: vi.fn(async () => true), stop: vi.fn()}, grabs: box,
  };
  app.player.play(songs, {context: {type: 'songs', title: ''} as never});
  app.go({name: 'event'});
});

test('Simple DJ grabs, drops and changes a piece', async () => {
  show(app);
  fireEvent.click(screen.getByRole('button', {name: 'Perform'}));
  const part = within(screen.getByRole('heading', {name: 'Song grabs'}).closest('section')!);
  await vi.waitFor(() => expect(part.getByRole<HTMLButtonElement>('button', {name: 'Grab'}).disabled).toBe(false));
  fireEvent.change(part.getByLabelText('Beats to grab'), {target: {value: '32'}});
  fireEvent.click(part.getByRole('button', {name: 'Grab'}));
  expect(box.grab).toHaveBeenLastCalledWith(null, 32, undefined);
  fireEvent.click(part.getByRole('button', {name: 'Teardrop 32'}));
  expect(box.hit).toHaveBeenCalledWith(0);
  // An empty pad takes a piece itself.
  fireEvent.click(part.getByRole('button', {name: '+3'}));
  expect(box.grab).toHaveBeenLastCalledWith(null, 32, 2);
  fireEvent.change(part.getByLabelText('Comes in'), {target: {value: 'swap'}});
  expect(box.change).toHaveBeenCalledWith(0, {how: 'swap'});
  fireEvent.click(part.getByRole('button', {name: 'Delete this grab'}));
  expect(box.remove).toHaveBeenCalledWith(0);
});

test('it says what went wrong', async () => {
  const notify = vi.spyOn(app, 'notify');
  vi.mocked(box.grab).mockResolvedValueOnce('full');
  await grab(app, null);
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('full'));
  vi.mocked(box.hit).mockResolvedValueOnce(false);
  await hitGrab(app, 0);
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('cannot be played'));
});
