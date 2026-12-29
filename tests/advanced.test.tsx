import {fireEvent, screen, waitFor, within} from '@testing-library/react';
import {beforeEach, expect, test, vi} from 'vitest';
import type {App, Dj} from '../src/app/app';
import {connectDesk, createDesk, type Desk} from '../src/app/desk';
import {connectReactions, pushable} from '../src/app/reactions';
import {EFFECTS} from '../src/sound/rack';
import {PLAIN_STRIP} from '../src/sound/strip';
import {createStore} from '../src/store/store';
import {NO_MARKS, type Marks} from '../src/store/songMarks';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {show} from './screen';

const off = Object.fromEntries([...EFFECTS, 'mix', 'loop'].map((one) => [one, 'off']));
const none = {key: '', url: '', positionMs: 0, durationMs: 0, running: false, rate: 1, current: false, beat: null};
let app: App;
let desk: Desk;
let marks: Marks;
let engine: Record<string, ReturnType<typeof vi.fn>>;
let strips: Array<{set: ReturnType<typeof vi.fn>}>;
beforeEach(async () => {
  app = await fakeApp();
  marks = NO_MARKS;
  strips = [{set: vi.fn()}, {set: vi.fn()}];
  engine = {
    setHand: vi.fn(), setMode: vi.fn(), mode: vi.fn(() => 'auto'), free: vi.fn(() => null), put: vi.fn(() => true), setReadyEarly: vi.fn(), hand: vi.fn(() => false), run: vi.fn(() => true), cue: vi.fn(), jumpTo: vi.fn(), fader: vi.fn(() => 0),
    setFader: vi.fn(() => true), setTempo: vi.fn(), setSync: vi.fn(() => false), synced: vi.fn(() => false), setKeepPitch: vi.fn(),
    decks: vi.fn(() => {
      const {queue, index} = app.player.getState();
      const at = {...none, url: 'x', positionMs: 61_000, durationMs: 200_000, beat: {atMs: 0, everyMs: 500}};
      return [
        queue[index] ? {...at, key: queue[index].key, running: true, current: true} : none,
        queue[index + 1] ? {...at, key: queue[index + 1].key, url: 'y'} : none,
      ];
    }),
  };
  const changed = createStore({times: 0});
  desk = createDesk({
    engine: engine as never,
    strips: strips as never,
    marks: {
      changed,
      get: () => marks,
      async set(_url, patch) {
        marks = {...marks, ...patch};
        changed.set({times: changed.get().times + 1});
      },
    },
    shape: () => null,
  });
  app.dj = {
    state: createStore({...off}) as unknown as Dj['state'],
    press: vi.fn(), mixNow: vi.fn(() => true), loop: vi.fn(async () => true), reset: vi.fn(), resize: vi.fn(async () => true),
    loopIn: vi.fn(() => true), loopOut: vi.fn(async () => true),
    looping: createStore<{beats: number | null; marked: boolean}>({beats: null, marked: false}),
    pads: {lamps: createStore({pads: Array(8).fill('off')}) as Dj['pads']['lamps'], hit: vi.fn(async () => true), stop: vi.fn()},
    desk,
  };
  connectDesk(app, desk);
  app.player.play(songs, {context: {type: 'songs', title: ''} as never});
  app.go({name: 'event'});
});

test('switching levels keeps the music, the queue and the settings', async () => {
  show(app);
  const before = app.player.getState();
  expect(screen.queryByRole('region', {name: 'Left deck'})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: 'Advanced DJ'}));
  const left = await screen.findByRole('region', {name: 'Left deck'});
  expect(within(left).getByText(songs[0].title)).toBeTruthy();
  expect(within(left).getByText(/120.0 BPM/)).toBeTruthy();
  desk.turn(0, {low: -40});
  expect(strips[0].set).toHaveBeenLastCalledWith({...PLAIN_STRIP, low: -40});
  fireEvent.click(screen.getByRole('button', {name: 'Back to Simple DJ'}));
  expect(engine.setMode).toHaveBeenLastCalledWith('auto');
  // Without the knobs on screen they must not colour the sound.
  expect(strips[0].set).toHaveBeenLastCalledWith(PLAIN_STRIP);
  expect(app.player.getState().queue).toEqual(before.queue);
  expect(app.player.getState().index).toBe(before.index);
  app.settings.set({djLevel: 'advanced'});
  expect(strips[0].set).toHaveBeenLastCalledWith({...PLAIN_STRIP, low: -40});
});

test('fader, speed, kills and loops do what they say', async () => {
  app.settings.set({djLevel: 'advanced'});
  show(app);
  const right = await screen.findByRole('region', {name: 'Right deck'});
  fireEvent.change(screen.getByLabelText('Crossfader'), {target: {value: '0.4'}});
  expect(engine.setFader).toHaveBeenCalledWith(0.4);
  fireEvent.click(within(right).getByRole('button', {name: 'Play'}));
  expect(engine.run).toHaveBeenCalledWith(true);
  fireEvent.click(within(screen.getByRole('group', {name: 'Right channel'})).getByRole('button', {name: 'Bass off'}));
  expect(desk.knobs.get().right.low).toBe(-40);
  fireEvent.click(within(right).getByRole('button', {name: 'Sync'}));
  expect(app.view.get().notice).toMatch(/do not fit/);
  // Auto DJ is one switch, and with it off the decks are free.
  fireEvent.click(screen.getByRole('button', {name: 'Auto DJ on'}));
  expect(engine.setMode).toHaveBeenLastCalledWith('free');
});

test('a mark is set here, and after that jumps back', async () => {
  app.settings.set({djLevel: 'advanced'});
  show(app);
  const left = await screen.findByRole('region', {name: 'Left deck'});
  fireEvent.click(within(left).getByRole('button', {name: '+3'}));
  expect(marks.cues[2]).toMatchObject({ms: 61_000, name: 'Mark 3'});
  fireEvent.click(await within(left).findByRole('button', {name: 'Mark 3'}));
  expect(engine.jumpTo).toHaveBeenCalledWith(0, 61_000);
});

test('the visuals answer to a pad, but never faster than they can calmly', () => {
  const push = vi.fn();
  connectReactions(app, push);
  const lamps = (lamp: string): void => app.dj!.pads.lamps.set({pads: Array(8).fill(lamp)} as never);
  lamps('on');
  expect(push).toHaveBeenCalledTimes(1);
  app.settings.set({links: {pad: 'next'}});
  const {visual} = app.settings.get();
  lamps('off');
  lamps('on');
  expect(push).toHaveBeenCalledTimes(1);
  expect(app.settings.get().visual).not.toBe(visual);

  let now = 0;
  const ear = pushable({hear: (a, b) => void (a.fill(0), b.fill(0))}, () => now);
  const [a, b] = [new Uint8Array(1024), new Uint8Array(1024)];
  const loud = (): number => (ear.hear(a, b), b[2]);
  ear.push();
  expect(loud()).toBeGreaterThan(200);
  now = 300;
  ear.push();
  expect(loud()).toBeLessThan(60);
  now = 400;
  expect(loud()).toBe(0);
});

test('Stutter starts the shortest loop, and ends it', async () => {
  const {stutter} = await import('../src/app/djActions');
  await stutter(app);
  expect(app.dj!.loop).toHaveBeenLastCalledWith(0.25, true);
  app.dj!.looping.set({beats: 4});
  await stutter(app);
  expect(app.dj!.resize).toHaveBeenLastCalledWith(0.25);
});

test('a song from the list or the search goes to the other deck, and the music plays on', async () => {
  app.settings.set({djLevel: 'advanced'});
  expect(engine.setReadyEarly).toHaveBeenLastCalledWith(true);
  show(app);
  const right = await screen.findByRole('region', {name: 'Right deck'});
  const playing = app.player.getState().queue[0].key;
  const box = within(right).getByRole('combobox') as HTMLInputElement;
  const second = (): string => app.player.getState().queue[1].song.id;
  const last = app.player.getState().queue.at(-1)!;
  fireEvent.focus(box);
  const many = app.player.getState().queue.length;
  fireEvent.click(within(right).getByRole('option', {name: new RegExp(last.song.title)}));
  await waitFor(() => expect(second()).toBe(last.song.id));
  expect(app.player.getState().queue).toHaveLength(many);
  expect(within(right).queryByRole('listbox')).toBeNull();
  // Typing searches all songs, and Enter takes the marked one.
  fireEvent.change(box, {target: {value: songs[0].title}});
  await within(right).findByText('From all songs');
  fireEvent.keyDown(box, {key: 'Enter'});
  expect(second()).not.toBe(last.song.id);
  expect(app.player.getState().queue[0].key).toBe(playing);
  expect(app.player.getState().index).toBe(0);
  // Escape only closes the list.
  fireEvent.change(box, {target: {value: 'x'}});
  fireEvent.keyDown(box, {key: 'Escape'});
  expect(within(right).queryByRole('listbox')).toBeNull();
  // The playing deck offers no other song until the music rests.
  const left = screen.getByRole('region', {name: 'Left deck'});
  expect(within(left).queryByRole('combobox')).toBeNull();
});
