import {createContext} from 'react';
import {createStore, type Store} from '../store/store';
import type {App} from './app';
import {createControls, type Control} from './controls';
import type {Desk} from './desk';

/** The parts of the browser's MIDI that are used. */
export interface MidiPort {
  name: string | null;
  state?: string;
}
export interface MidiIn extends MidiPort {
  onmidimessage: ((e: {data: Uint8Array | null}) => void) | null;
}
export interface MidiOut extends MidiPort {
  send(data: number[]): void;
}
export interface MidiAccess {
  inputs: {forEach(fn: (one: MidiIn) => void): void};
  outputs: {forEach(fn: (one: MidiOut) => void): void};
  onstatechange: (() => void) | null;
}

export interface Midi {
  controls: Record<string, Control>;
  state: Store<{can: boolean; asking: boolean; refused: boolean; decks: Array<{name: string; known: boolean}>; learning: boolean; wants: string}>;
  connect(): Promise<void>;
  /** Learning: pick a control on screen, then move the one on the deck. */
  learn(on: boolean): void;
  want(id: string): void;
  forget(name: string): void;
}
export const MidiContext = createContext<Midi | null>(null);

const LIGHTS_MS = 100;
/** A slider on the deck takes over only once it is this close to the one on screen, so nothing jumps. */
const CLOSE = 0.04;
const hex = (...bytes: number[]): string => bytes.map((one) => one.toString(16).padStart(2, '0')).join('');

/** What the buttons of a Pioneer DDJ-FLX4 send. Its sliders send a second, finer number 0x20 further on. */
export function flx4(): Map<string, string> {
  const map = new Map<string, string>();
  ['left', 'right'].forEach((side, n) => {
    const note = (code: number, id: string): unknown => map.set(hex(0x90 + n, code), `${side}.${id}`);
    const cc = (code: number, id: string): unknown => map.set(hex(0xb0 + n, code), `${side}.${id}`);
    const buttons: Array<[number, string]> = [
      [0x0b, 'play'], [0x0c, 'cue'], [0x48, 'start'], [0x58, 'sync'], [0x60, 'range'], [0x54, 'phones'], [0x10, 'loopIn'], [0x11, 'loopOut'],
      [0x4d, 'reloop'], [0x51, 'half'], [0x53, 'double'], [0x36, 'touch'], [0x67, 'touch'],
      [0x1b, 'mode.cues'], [0x1e, 'mode.effects'], [0x20, 'mode.jump'], [0x22, 'mode.sounds'], [0x6d, 'mode.loops'], [0x6f, 'mode.key'], [0x6b, 'mode.grabs'],
    ];
    for (const [code, id] of buttons) note(code, id);
    const turns: Array<[number, string]> = [
      [0x22, 'wheel'], [0x23, 'edge'], [0x21, 'edge'], [0x29, 'search'], [0x00, 'tempo'], [0x04, 'gain'], [0x07, 'high'], [0x0b, 'mid'], [0x0f, 'low'], [0x13, 'volume'],
    ];
    for (const [code, id] of turns) cc(code, id);
    const pads: Array<[number, string]> = [[0x00, 'cues'], [0x10, 'effects'], [0x20, 'jump'], [0x30, 'sounds'], [0x50, 'grabs'], [0x60, 'loops'], [0x70, 'key']];
    for (const status of [0x97, 0x98]) {
      for (const [from, id] of pads) for (let i = 0; i < 8; i++) map.set(hex(status + n * 2, from + i), `${side}.${id}${i + 1}`);
    }
    // With Shift, a mark is deleted.
    for (let i = 0; i < 8; i++) map.set(hex(0x98 + n * 2, i), `${side}.clear${i + 1}`);
    map.set(hex(0xb6, 0x17 + n), `${side}.filter`);
    map.set(hex(0x96, 0x46 + n), `${side}.load`);
  });
  const rest: Array<[number, number, string]> = [
    [0xb6, 0x1f, 'fader'], [0xb6, 0x0c, 'room'], [0xb6, 0x40, 'browse'], [0x94, 0x47, 'effect'], [0x94, 0x63, 'effectNext'], [0x94, 0x64, 'effectBack'], [0xb4, 0x02, 'effectLevel'],
  ];
  for (const [status, code, id] of rest) map.set(hex(status, code), id);
  return map;
}
const FLX4 = flx4();
/** Its wheels count around 64, and sliders come in two halves. */
const isFlx4 = (name: string): boolean => /FLX4/i.test(name);

/** Steps of a wheel: some decks count around 64, others count up from 0 and down from 127. */
export const stepsOf = (value: number, around64: boolean): number => (around64 || (value >= 32 && value < 96) ? value - 64 : value < 32 ? value : value - 128);

export function createMidi(
  app: App,
  desk: Desk,
  request: (() => Promise<MidiAccess>) | undefined = 'requestMIDIAccess' in navigator
    ? () => (navigator as unknown as {requestMIDIAccess(): Promise<MidiAccess>}).requestMIDIAccess()
    : undefined,
): Midi {
  const controls = createControls(app, desk);
  const state: Midi['state'] = createStore({can: request !== undefined, asking: false, refused: false, decks: [] as Array<{name: string; known: boolean}>, learning: false, wants: ''});
  let access: MidiAccess | null = null;
  const high = new Map<string, number>();
  const sliders = new Map<string, {was: number | null; sent: number | null}>();
  const shown = new Map<string, boolean>();

  const mapOf = (name: string): Map<string, string> => {
    const learned = app.settings.get().midiLearned[name];
    const own = typeof learned === 'object' && learned !== null ? Object.entries(learned).filter(([, id]) => controls[id] !== undefined) : [];
    return new Map([...(isFlx4(name) ? FLX4 : []), ...own]);
  };

  const slide = (key: string, one: Control, value: number): void => {
    const slider = sliders.get(key) ?? {was: null, sent: null};
    sliders.set(key, slider);
    const now = one.at?.() ?? value;
    const mine = slider.sent !== null && Math.abs(now - slider.sent) < 0.02;
    const passed = slider.was !== null && (slider.was - now) * (value - now) <= 0;
    slider.was = value;
    if (!mine && !passed && Math.abs(value - now) > CLOSE) {
      slider.sent = null;
      return;
    }
    one.to!(value);
    // It may have ended somewhere else than asked, so look.
    slider.sent = one.at?.() ?? value;
  };

  const take = (name: string, data: Uint8Array): void => {
    const [status, code, value = 0] = data;
    const kind = status & 0xf0;
    if (kind !== 0x80 && kind !== 0x90 && kind !== 0xb0) return;
    const key = hex(kind === 0x80 ? status + 0x10 : status, code);
    const pressed = kind === 0x90 ? value > 0 : kind === 0xb0 && value > 0;
    const {learning, wants} = state.get();
    if (learning) {
      if (wants === '' || (kind !== 0xb0 && !pressed)) return;
      const one = controls[wants];
      // A button is no good for a slider, and a slider none for a button.
      if ((one.to !== undefined || one.turn !== undefined) !== (kind === 0xb0)) return;
      const {midiLearned} = app.settings.get();
      app.settings.set({midiLearned: {...midiLearned, [name]: {...midiLearned[name], [key]: wants}}});
      sliders.delete(name + key);
      state.set({wants: ''});
      return app.notify(`Learned: ${one.name}.`);
    }
    const map = mapOf(name);
    if (isFlx4(name) && kind === 0xb0 && !map.has(key) && code >= 0x20) {
      // The finer half of a slider.
      const rough = hex(status, code - 0x20);
      const one = controls[map.get(rough) ?? ''];
      if (one?.to !== undefined && high.has(rough)) slide(name + rough, one, (high.get(rough)! * 128 + value) / 16383);
      return;
    }
    const one = controls[map.get(key) ?? ''];
    if (one === undefined) return;
    if (one.turn !== undefined) one.turn(stepsOf(value, isFlx4(name) && map.get(key) !== 'browse'));
    else if (one.to !== undefined) {
      if (isFlx4(name)) high.set(key, value);
      else slide(name + key, one, value / 127);
    } else if (pressed) one.down?.();
    else one.up?.();
  };

  const bind = (): void => {
    const decks: Array<{name: string; known: boolean}> = [];
    access?.inputs.forEach((one) => {
      const name = one.name ?? 'DJ deck';
      if (one.state === 'disconnected') return;
      decks.push({name, known: isFlx4(name)});
      one.onmidimessage = (e) => e.data && take(name, e.data);
    });
    // A deck that was pulled out while a hand was on it must not hold the song.
    if (decks.length < state.get().decks.length) for (const side of ['left', 'right']) for (const id of ['touch', 'cue']) controls[`${side}.${id}`].up?.();
    shown.clear();
    sliders.clear();
    state.set({decks});
  };

  const light = (): void => {
    access?.outputs.forEach((out) => {
      if (out.state === 'disconnected') return;
      const name = out.name ?? 'DJ deck';
      for (const [key, id] of mapOf(name)) {
        const one = controls[id];
        // Only buttons have a light, and it listens to the same message.
        if (one?.lit === undefined || !key.startsWith('9')) continue;
        const on = one.lit();
        if (shown.get(name + key) === on) continue;
        shown.set(name + key, on);
        try {
          out.send([parseInt(key.slice(0, 2), 16), parseInt(key.slice(2), 16), on ? 127 : 0]);
        } catch {
          // It was just pulled out.
        }
      }
    });
  };

  const connect = async (): Promise<void> => {
    if (request === undefined || access !== null) return;
    state.set({asking: true, refused: false});
    try {
      access = await request();
      access.onstatechange = bind;
      bind();
      setInterval(light, LIGHTS_MS);
      if (!app.settings.get().midi) app.settings.set({midi: true});
    } catch {
      state.set({refused: true});
    }
    state.set({asking: false});
  };
  if (app.settings.get().midi) void connect();

  return {
    controls,
    state,
    connect,
    learn: (learning) => state.set({learning, wants: ''}),
    want: (wants) => state.set({wants}),
    forget(name) {
      const {[name]: _gone, ...midiLearned} = app.settings.get().midiLearned;
      app.settings.set({midiLearned});
      shown.clear();
    },
  };
}
