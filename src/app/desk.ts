import type {App} from './app';
import type {Phones} from '../sound/phones';
import type {SongShape} from '../sound/shape';
import {PLAIN_STRIP, slideLoud, type Strip, type StripKnobs} from '../sound/strip';
import type {Effect} from '../sound/rack';
import type {HandMix} from '../sound/webEngine';
import type {SongMarks} from '../store/songMarks';
import {createStore, type Store} from '../store/store';

export const PAD_MODES = ['cues', 'loops', 'jump', 'sounds', 'grabs', 'effects', 'key'] as const;
/** What the eight pads of a deck do. */
export type PadMode = (typeof PAD_MODES)[number];
/** How far the speed slider reaches, in percent. */
export const RANGES = [6, 10, 16];

/** Everything the two decks of Advanced DJ need. */
export interface Desk extends HandMix {
  marks: SongMarks;
  /** What is known about a song, with corrections. */
  shape(url: string): SongShape | null;
  /** The tone knobs of the left and the right deck. */
  knobs: Store<{left: StripKnobs; right: StripKnobs}>;
  turn(side: number, patch: Partial<StripKnobs>): void;
  plainKnobs(): void;
  /** Turns every knob to the middle, slowly enough that nobody hears a jump. */
  easeKnobs(ms: number): void;
  /** What goes to the headphones: the decks, how much of the room against them, and how loud. */
  phones: Store<{left: boolean; right: boolean; room: number; volume: number}>;
  /** The buttons and lists of the decks. `row` is the marked song of those that come next. */
  look: Store<{left: PadMode; right: PadMode; row: number; range: number; effect: Effect}>;
  /** Simple DJ shows no knobs, so there they do nothing. They are back with Advanced DJ. */
  useKnobs(on: boolean): void;
}

export function createDesk(d: {
  engine: HandMix;
  strips: [Strip, Strip];
  marks: SongMarks;
  shape: Desk['shape'];
  phones?: Pick<Phones, 'set'>;
  /** Tells how far the volume slider of a deck lets the sound through. */
  volume?(side: number, loud: number): void;
}): Desk {
  const knobs = createStore<{left: StripKnobs; right: StripKnobs}>({left: PLAIN_STRIP, right: PLAIN_STRIP});
  let on = false;
  const apply = (): void => {
    const {left, right} = knobs.get();
    d.strips[0].set(on ? left : PLAIN_STRIP);
    d.strips[1].set(on ? right : PLAIN_STRIP);
    d.volume?.(0, on ? slideLoud(left.volume) : 1);
    d.volume?.(1, on ? slideLoud(right.volume) : 1);
  };
  knobs.subscribe(apply);
  const phones = createStore({left: false, right: false, room: 0, volume: 0.7});
  const hear = (): void => d.phones?.set(phones.get());
  phones.subscribe(hear);
  hear();
  let easing: ReturnType<typeof setInterval> | undefined;
  return {
    ...d.engine,
    marks: d.marks,
    shape: d.shape,
    knobs,
    phones,
    look: createStore<ReturnType<Desk['look']['get']>>({left: 'cues', right: 'cues', row: 0, range: 10, effect: 'echo'}),
    easeKnobs(ms) {
      clearInterval(easing);
      const [from, since] = [knobs.get(), Date.now()];
      easing = setInterval(() => {
        const at = Math.min(1, (Date.now() - since) / ms);
        const ease = (one: StripKnobs): StripKnobs =>
          Object.fromEntries(Object.entries(PLAIN_STRIP).map(([k, plain]) => [k, one[k as keyof StripKnobs] * (1 - at) + plain * at])) as unknown as StripKnobs;
        if (at === 1) clearInterval(easing);
        knobs.set({left: ease(from.left), right: ease(from.right)});
      }, 50);
    },
    turn(side, patch) {
      clearInterval(easing);
      knobs.set(side === 0 ? {left: {...knobs.get().left, ...patch}} : {right: {...knobs.get().right, ...patch}});
    },
    plainKnobs: () => knobs.set({left: PLAIN_STRIP, right: PLAIN_STRIP}),
    useKnobs(to) {
      on = to;
      apply();
    },
  };
}

const EASE_MS = 2500;

/** Sends the headphones where they were chosen to be. */
export function connectPhones(app: App, phones: Phones): void {
  let asked = '';
  const follow = (): void => {
    const {phonesId} = app.settings.get();
    if (phonesId === asked) return;
    asked = phonesId;
    phones.route(phonesId).then((good) => {
      if (!good && asked === phonesId) app.notify(phonesId === 'deck' ? 'These speakers have no second pair of outputs for headphones.' : 'The headphones you picked are not connected.');
    });
  };
  follow();
  app.settings.subscribe(follow);
}

/** Follows the choice between Simple and Advanced DJ. The music goes on either way. */
export function connectDesk(app: App, desk: Desk): () => void {
  let level = '';
  let auto: boolean | null = null;
  let keep: boolean | null = null;
  const follow = (): void => {
    const {djLevel, keepPitch, autoDj} = app.settings.get();
    if (keepPitch !== keep) desk.setKeepPitch((keep = keepPitch));
    if (djLevel === level && autoDj === auto) return;
    // Auto DJ mixes with the knobs in the middle.
    if (autoDj && auto === false && djLevel === 'advanced') desk.easeKnobs(EASE_MS);
    if (djLevel !== level) desk.useKnobs(djLevel === 'advanced');
    [level, auto] = [djLevel, autoDj];
    desk.setReadyEarly(level === 'advanced');
    desk.setMode(autoDj ? 'auto' : level === 'advanced' ? 'free' : 'turns');
  };
  follow();
  return app.settings.subscribe(follow);
}
