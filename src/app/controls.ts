import {EFFECTS, type Effect} from '../sound/rack';
import type {Song} from '../shared';
import type {App} from './app';
import {PAD_MODES, RANGES, type Desk, type PadMode} from './desk';
import {cueAt, grab, hitGrab, hitPad, mixNow, sizeLoop} from './djActions';
import {isPlaying} from './playing';

/**
 * Everything a DJ deck has, in one list: the buttons on screen and the ones on a cable do the same.
 * `down` and `up` are for buttons, `to` for sliders from 0 to 1, and `turn` for wheels, in steps.
 */
export interface Control {
  name: string;
  down?(): void;
  up?(): void;
  to?(value: number): void;
  /** Where a slider stands now. */
  at?(): number;
  turn?(steps: number): void;
  lit?(): boolean;
}

export const LOOP_SIZES: Array<[number, string]> = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16'], [32, '32']];
export const JUMPS = [-1, 1, -2, 2, -4, 4, -8, 8];
export const KEYS = [-3, -2, -1, 0, 1, 2, 3, 4];
/** A record turns once in 1.8 seconds, and the wheel of a deck has 720 steps. */
const STEP_MS = 1800 / 720;
const SEARCH_MS = 60;
const PUSH_MS = 0.6;

const NOT_NOW = 'Switch Auto DJ off to play this deck by hand.';
const NOT_YET = 'The decks are not ready yet. Try again in a moment.';

export const nameOf = (side: number): 'left' | 'right' => (side === 0 ? 'left' : 'right');

/** The songs that come next and are not on a deck, for the list between the decks. */
export function comingUp(app: App, desk: Desk): Array<{key: string; song: Song}> {
  const {queue, index} = app.player.getState();
  const on = desk.decks().map((one) => one.key);
  return queue.slice(index + 1).filter((one) => !on.includes(one.key));
}

/** Puts a song on a deck. It is in the queue then, and the one it replaces comes after it. */
export function loadOn(app: App, desk: Desk, side: number, song: Song, key = ''): void {
  const {player} = app;
  const now = player.getState();
  if (now.queue[now.index] === undefined) return player.play([song], {context: {type: 'songs', name: 'Songs'}});
  const deck = desk.decks()[side];
  const free = desk.free();
  const playing = isPlaying(player);
  const loud = deck.running && (free === null ? deck.current || desk.hand() : heard(desk, side));
  if (loud) return app.notify('People hear this deck. Fade it out or stop it first.');
  if (free === null && !app.settings.get().autoDj && app.settings.get().djLevel === 'advanced' && deck.current && playing) return app.notify(NOT_YET);
  // A song that is waiting already moves up. It is not queued twice.
  const next = now.queue.slice(now.index + 1);
  const waiting = next.find((one) => one.key === key) ?? next.find((one) => one.song.id === song.id);
  if (waiting) app.moveInQueue(waiting.key, now.index + 1);
  else player.playNext([song]);
  const after = player.getState();
  const made = after.queue[after.index + 1];
  if (made === undefined) return;
  if (free !== null) {
    if (!desk.put(side, made.key)) app.notify(NOT_YET);
  } else if (deck.current && !playing) {
    player.jumpTo(made.key);
  }
}

/** Does the room hear this deck? */
export function heard(desk: Desk, side: number): boolean {
  const {volume} = desk.knobs.get()[nameOf(side)];
  const open = side === 0 ? 2 * (1 - desk.fader()) : 2 * desk.fader();
  return Math.min(1, open) * volume * volume >= 0.02;
}

export function createControls(app: App, desk: Desk): Record<string, Control> {
  const all: Record<string, Control> = {};
  const advanced = (): boolean => app.settings.get().djLevel === 'advanced';
  /** The free decks, or a word about why not. */
  const free = (): ReturnType<Desk['free']> => {
    const decks = desk.free();
    if (decks === null) app.notify(app.settings.get().autoDj ? NOT_NOW : NOT_YET);
    return decks;
  };
  const noBeat = (good: boolean): void => {
    if (!good) app.notify('This part has no steady beat. Set the loop with In and Out.');
  };

  for (const side of [0, 1]) {
    const where = nameOf(side);
    const add = (id: string, name: string, control: Omit<Control, 'name'>): void => {
      all[`${where}.${id}`] = {name: `${side === 0 ? 'Left' : 'Right'} deck: ${name}`, ...control};
    };
    const deck = (): ReturnType<Desk['decks']>[number] => desk.decks()[side];
    const view = (): ReturnType<NonNullable<ReturnType<Desk['free']>>['view']> | undefined => desk.free()?.view(side);
    let touched = false;

    add('play', 'Play', {
      down() {
        const [now, decks] = [deck(), desk.free()];
        if (decks !== null) {
          if (now.running && view()?.running) decks.pause(side);
          else if (!decks.play(side)) app.notify(NOT_YET);
          else if (!isPlaying(app.player)) app.player.toggle();
        } else if (now.current) app.player.toggle();
        else if (!desk.run(!now.running)) app.notify('This deck is not ready. Start the music and wait a moment.');
      },
      lit: () => deck().running,
    });
    add('cue', 'Cue', {down: () => free()?.cueDown(side), up: () => desk.free()?.cueUp(side), lit: () => deck().key !== '' && !deck().running});
    add('start', 'To the start', {down: () => (desk.free() ? desk.free()!.toStart(side) : desk.jumpTo(side, 0))});
    add('sync', 'Beat sync', {
      down() {
        const decks = desk.free();
        const on = decks ? view()!.sync : desk.synced();
        if (!(decks ? decks.setSync(side, !on) : desk.setSync(!on)) && !on) app.notify('These two songs do not fit together on the beat.');
      },
      lit: () => view()?.sync ?? desk.synced(),
    });
    add('phones', 'Headphones', {
      down() {
        desk.phones.set({[where]: !desk.phones.get()[where]});
        if (app.settings.get().phonesId === '') app.notify('Pick where your headphones are, under Headphones between the decks.');
      },
      lit: () => desk.phones.get()[where],
    });
    add('range', 'Speed range', {down: () => desk.look.set({range: RANGES[(RANGES.indexOf(desk.look.get().range) + 1) % RANGES.length]})});
    add('load', 'Load the marked song', {
      down() {
        const rows = comingUp(app, desk);
        const row = rows[Math.min(desk.look.get().row, rows.length - 1)];
        if (row === undefined) return app.notify('Nothing is waiting in the queue. Add a song first.');
        loadOn(app, desk, side, row.song, row.key);
      },
    });

    // The wheel: on its top it scratches, at its edge it pushes, and on a stopped deck it looks for a place.
    const wheel = (ms: number, push: boolean): void => {
      const [decks, now] = [desk.free(), deck()];
      if (now.key === '') return;
      if (decks === null) {
        if (!now.running && !now.current) desk.cue(Math.max(0, now.positionMs + ms));
      } else if (touched) decks.move(side, ms);
      else if (now.running && push) decks.nudge(side, ms);
      else decks.seek(side, Math.max(0, now.positionMs + ms));
    };
    add('touch', 'Hand on the wheel', {
      down() {
        const decks = desk.free();
        if (decks === null) return;
        touched = true;
        decks.grab(side);
      },
      up() {
        if (touched) desk.free()?.drop(side);
        touched = false;
      },
    });
    add('wheel', 'Wheel', {turn: (steps) => wheel(steps * STEP_MS, false)});
    add('edge', 'Edge of the wheel', {turn: (steps) => wheel(steps * (deck().running && !touched ? PUSH_MS : STEP_MS), true)});
    add('search', 'Fast search', {turn: (steps) => wheel(steps * SEARCH_MS, false)});

    const loops = (beats: number): void => {
      const decks = desk.free();
      if (decks !== null) return noBeat(decks.loop(side, beats));
      if (deck().current) void sizeLoop(app, beats);
      else app.notify(app.settings.get().autoDj ? NOT_NOW : NOT_YET);
    };
    const running = (): number | null => (desk.free() ? (view()!.loop?.on ? view()!.loop!.beats : null) : deck().current ? (app.dj?.looping.get().beats ?? null) : null);
    const looping = (): boolean => (desk.free() ? view()?.loop?.on === true : running() !== null);
    const scale = (by: number): void => {
      const decks = desk.free();
      const beats = running();
      if (decks !== null) decks.scaleLoop(side, by);
      else if (beats !== null) void app.dj?.resize(beats * by);
    };
    add('loopIn', 'Loop in', {
      down: () => (desk.free() ? desk.free()!.loopIn(side) : deck().current ? void app.dj?.loopIn() : app.notify(NOT_NOW)),
      lit: () => (desk.free() ? view()!.inMs !== null || looping() : deck().current && app.dj?.looping.get().marked === true),
    });
    add('loopOut', 'Loop out', {
      async down() {
        const decks = desk.free();
        const good = decks ? decks.loopOut(side) : deck().current ? await app.dj?.loopOut() : true;
        if (!good) app.notify('Press In first, and Out a little later.');
      },
      lit: looping,
    });
    add('reloop', 'Loop off or back on', {
      down() {
        const decks = desk.free();
        const beats = running();
        if (decks !== null) {
          if (!decks.reloop(side)) app.notify('There is no loop to go back to yet.');
        } else if (beats !== null) void app.dj?.loop(beats);
      },
      lit: looping,
    });
    add('loop4', 'Loop of 4 beats', {down: () => loops(4), lit: looping});
    add('half', 'Half the loop', {down: () => scale(0.5)});
    add('double', 'Double the loop', {down: () => scale(2)});

    const jump = (beats: number): void => {
      const decks = desk.free();
      const now = deck();
      if (decks !== null) return noBeat(decks.beatJump(side, beats));
      if (now.beat !== null) desk.jumpTo(side, Math.max(0, now.positionMs + beats * now.beat.everyMs));
    };
    // In Simple DJ there is only the song that plays.
    const mine = (): number | null => (advanced() ? side : null);
    add('grab', 'Grab the last beats', {down: () => void grab(app, mine())});
    const pads: Record<PadMode, (i: number) => Omit<Control, 'name'>> = {
      cues: (i) => ({down: () => cueAt(app, desk, side, i), lit: () => deck().url !== '' && desk.marks.get(deck().url).cues[i] !== null}),
      loops: (i) => ({down: () => loops(LOOP_SIZES[i][0]), lit: () => running() === LOOP_SIZES[i][0]}),
      jump: (i) => ({down: () => jump(JUMPS[i])}),
      sounds: (i) => ({down: () => void hitPad(app, i), lit: () => app.dj?.pads.lamps.get().pads[i] === 'on'}),
      grabs: (i) => ({down: () => void hitGrab(app, i, mine()), lit: () => app.dj?.grabs?.lamps.get().pads[i] === 'on'}),
      effects: (i) => ({
        down: () => (EFFECTS[i] ? app.dj?.press(EFFECTS[i]) : app.dj?.reset()),
        lit: () => EFFECTS[i] !== undefined && app.dj?.state.get()[EFFECTS[i]] === 'on',
      }),
      key: (i) => ({down: () => free()?.shift(side, KEYS[i]), lit: () => view()?.key === KEYS[i]}),
    };
    for (const mode of PAD_MODES) {
      add(`mode.${mode}`, `Pads for ${mode}`, {down: () => desk.look.set({[where]: mode}), lit: () => desk.look.get()[where] === mode});
      for (let i = 0; i < 8; i++) add(`${mode}${i + 1}`, `Pad ${i + 1} of ${mode}`, pads[mode](i));
    }
    // A pad that was learned does what the pads on screen do at that moment.
    for (let i = 0; i < 8; i++) {
      const now = (): Control => all[`${where}.${desk.look.get()[where]}${i + 1}`];
      add(`pad${i + 1}`, `Pad ${i + 1}`, {down: () => now().down?.(), lit: () => now().lit?.() ?? false});
      add(`clear${i + 1}`, `Delete mark ${i + 1}`, {
        down() {
          const {url} = deck();
          if (url === '') return;
          desk.marks.set(url, {cues: desk.marks.get(url).cues.map((cue, n) => (n === i ? null : cue))}).catch(() => app.notify('This mark could not be saved.'));
        },
      });
    }

    const knob = (id: 'low' | 'mid' | 'high' | 'gain' | 'filter' | 'volume', name: string, to: (v: number) => number, at: (v: number) => number): void =>
      add(id, name, {to: (v) => desk.turn(side, {[id]: to(v)}), at: () => at(desk.knobs.get()[where][id])});
    // The left half of a tone knob goes down to nothing, the right half up a little.
    const tone = [(v: number) => (v >= 0.5 ? (v - 0.5) * 12 : v < 0.01 ? -40 : (0.5 - v) * -52), (db: number) => (db >= 0 ? 0.5 + db / 12 : Math.max(0, 0.5 + db / 52))] as const;
    knob('high', 'High', ...tone);
    knob('mid', 'Mid', ...tone);
    knob('low', 'Bass', ...tone);
    knob('gain', 'Trim', (v) => (v >= 0.5 ? (v - 0.5) * 12 : (0.5 - v) * -48), (db) => (db >= 0 ? 0.5 + db / 12 : 0.5 + db / 48));
    knob('filter', 'Filter', (v) => (Math.abs(v - 0.5) < 0.015 ? 0 : v * 2 - 1), (v) => (v + 1) / 2);
    knob('volume', 'Volume', (v) => v, (v) => v);
    add('tempo', 'Speed', {
      to: (v) => desk.setTempo(side, 1 + ((v * 2 - 1) * desk.look.get().range) / 100),
      at: () => (((deck().rate - 1) * 100) / desk.look.get().range + 1) / 2,
    });
  }

  const add = (id: string, name: string, control: Omit<Control, 'name'>): void => void (all[id] = {name, ...control});
  add('fader', 'Crossfader', {to: (v) => desk.setFader(v), at: desk.fader});
  add('room', 'Headphones: deck or room', {to: (room) => desk.phones.set({room}), at: () => desk.phones.get().room});
  add('phonesVolume', 'Headphone volume', {to: (volume) => desk.phones.set({volume}), at: () => desk.phones.get().volume});
  add('auto', 'Auto DJ', {down: () => app.settings.set({autoDj: !app.settings.get().autoDj}), lit: () => app.settings.get().autoDj});
  add('mix', 'Mix now', {down: () => mixNow(app)});
  add('browse', 'Go through the queue', {
    turn(steps) {
      const last = comingUp(app, desk).length - 1;
      desk.look.set({row: Math.max(0, Math.min(last, desk.look.get().row + Math.sign(steps)))});
    },
  });
  const effect = (by: number): void => {
    const at = EFFECTS.indexOf(desk.look.get().effect);
    desk.look.set({effect: EFFECTS[(at + by + EFFECTS.length) % EFFECTS.length] as Effect});
  };
  add('effectNext', 'Next effect', {down: () => effect(1)});
  add('effectBack', 'Effect before', {down: () => effect(-1)});
  add('effect', 'Effect on or off', {down: () => app.dj?.press(desk.look.get().effect), lit: () => app.dj?.state.get()[desk.look.get().effect] === 'on'});
  add('effectLevel', 'Strength of the effect', {
    to: (v) => app.settings.set({amounts: {...app.settings.get().amounts, [desk.look.get().effect]: v}}),
    at: () => app.settings.get().amounts[desk.look.get().effect] ?? 0.5,
  });

  // In Simple DJ the decks are not on screen, so only what is there answers.
  const simple = new Set(['auto', 'mix', 'effect', 'effectNext', 'effectBack', 'effectLevel']);
  for (const [id, one] of Object.entries(all)) {
    if (simple.has(id) || /\.((sounds|effects|grabs)\d|grab$)/.test(id)) continue;
    for (const part of ['down', 'to', 'turn'] as const) {
      const act = one[part] as ((v: number) => void) | undefined;
      if (act !== undefined) one[part] = ((v: number) => (advanced() ? act(v) : undefined)) as never;
    }
  }
  return all;
}
