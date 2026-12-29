import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import type {App} from '../src/app/app';
import {createDesk, type Desk} from '../src/app/desk';
import {createMidi, stepsOf, type Midi, type MidiAccess, type MidiIn} from '../src/app/midi';
import {createStore} from '../src/store/store';
import {NO_MARKS} from '../src/store/songMarks';
import {fakeApp} from './fakeApp';

let app: App;
let desk: Desk;
let midi: Midi;
let input: MidiIn;
let sent: number[][];
let fader: number;
let deck: Record<string, ReturnType<typeof vi.fn>>;
const send = (...bytes: number[]): void => input.onmidimessage!({data: new Uint8Array(bytes)});

async function plug(name: string): Promise<void> {
  vi.useFakeTimers();
  input = {name, onmidimessage: null};
  const access: MidiAccess = {
    inputs: {forEach: (fn) => fn(input)},
    outputs: {forEach: (fn) => fn({name, send: (data) => void sent.push(data)})},
    onstatechange: null,
  };
  midi = createMidi(app, desk, async () => access);
  await midi.connect();
}

afterEach(() => void vi.useRealTimers());
beforeEach(async () => {
  app = await fakeApp();
  sent = [];
  fader = 0;
  const view = {item: null, running: false, sync: true, loop: null, inMs: null, key: 0};
  deck = Object.fromEntries(['cueDown', 'cueUp', 'grab', 'move', 'drop', 'nudge', 'seek', 'pause', 'loopIn', 'shift'].map((id) => [id, vi.fn()]));
  Object.assign(deck, {play: vi.fn(() => true), loop: vi.fn(() => true), beatJump: vi.fn(() => true), view: vi.fn(() => view)});
  const now = {key: 'a', url: 'x', positionMs: 1000, durationMs: 9000, running: true, rate: 1, current: true, beat: null};
  desk = createDesk({
    engine: {free: () => deck, decks: () => [now, now], fader: () => fader, setFader: (at: number) => ((fader = at), true), setTempo: vi.fn(), synced: () => false, hand: () => true} as never,
    strips: [{set: vi.fn()}, {set: vi.fn()}] as never,
    marks: {changed: createStore({times: 0}), get: () => NO_MARKS, set: vi.fn(async () => undefined)},
    shape: () => null,
  });
  app.settings.set({djLevel: 'advanced', autoDj: false});
});

test('an FLX4 works when it is plugged in', async () => {
  await plug('DDJ-FLX4 MIDI 1');
  send(0x91, 0x0c, 127);
  expect(deck.cueDown).toHaveBeenCalledWith(1);
  send(0x91, 0x0c, 0);
  expect(deck.cueUp).toHaveBeenCalledWith(1);
  send(0x97, 0x62, 127);
  expect(deck.loop).toHaveBeenCalledWith(0, 1);
  // A hand on the wheel scratches, and the edge pushes.
  send(0x90, 0x36, 127);
  send(0xb0, 0x22, 65);
  expect(deck.move.mock.calls[0][1]).toBeCloseTo(2.5);
  send(0x90, 0x36, 0);
  expect(deck.drop).toHaveBeenCalledWith(0);
  send(0xb0, 0x21, 63);
  expect(deck.nudge.mock.calls[0][1]).toBeLessThan(0);
  // The lights show what is on.
  vi.advanceTimersByTime(150);
  expect(sent).toContainEqual([0x90, 0x58, 127]);
});

test('a slider takes over only when it meets the one on screen', async () => {
  await plug('DDJ-FLX4 MIDI 1');
  const to = (at: number): void => {
    const all = Math.round(at * 16383);
    send(0xb6, 0x1f, all >> 7);
    send(0xb6, 0x3f, all & 127);
  };
  fader = 0.5;
  to(0.9);
  to(0.7);
  expect(fader).toBe(0.5);
  to(0.45);
  expect(fader).toBeCloseTo(0.45, 2);
  to(0.1);
  expect(fader).toBeCloseTo(0.1, 2);
  // Somebody moved it on screen, so it has to be met again.
  fader = 0.8;
  to(0.12);
  expect(fader).toBe(0.8);
});

test('another deck learns its controls, and keeps them', async () => {
  await plug('Some Mixer');
  send(0x95, 0x01, 127);
  expect(deck.play).not.toHaveBeenCalled();
  midi.learn(true);
  midi.want('right.cue');
  // A slider cannot become a button.
  send(0xb5, 0x01, 20);
  expect(midi.state.get().wants).toBe('right.cue');
  send(0x95, 0x01, 127);
  midi.learn(false);
  send(0x95, 0x01, 127);
  expect(deck.cueDown).toHaveBeenCalledWith(1);
  expect(app.settings.get().midiLearned['Some Mixer']).toEqual({'9501': 'right.cue'});
  midi.forget('Some Mixer');
  send(0x95, 0x01, 127);
  expect(deck.cueDown).toHaveBeenCalledTimes(1);
});

test('wheels count in two ways', () => {
  expect([stepsOf(65, true), stepsOf(63, false), stepsOf(1, false), stepsOf(127, false), stepsOf(1, true)]).toEqual([1, -1, 1, -1, -63]);
});
