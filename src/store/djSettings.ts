import type {AppSettings, DjPad, Equal} from '../contracts';
import {MADE, type Made} from '../sound/madeSounds';
import {BANDS, MOST_DB} from '../sound/rack';

export const PAD_COLORS = ['#ff5d5d', '#ff9f43', '#ffd93d', '#5ddb7c', '#3dd6d0', '#5b9dff', '#a97bff', '#ff7bc8'];

const PADS: DjPad[] = (Object.keys(MADE) as Made[]).map((sound, i) => ({
  name: MADE[sound], color: PAD_COLORS[i], sound, volume: 0.7, play: 'once', onBeat: true,
}));
export const FLAT: Equal = {on: false, bands: BANDS.map(() => 0), preamp: 0};

/** Ten bands from low to high. The preamp makes room for what goes up. */
export const EQUAL_PRESETS: Array<{name: string; bands: number[]; preamp: number}> = [
  {name: 'Flat', bands: FLAT.bands, preamp: 0},
  {name: 'More bass', bands: [5, 5, 4, 2, 0, 0, 0, 0, 0, 0], preamp: -4},
  {name: 'Small speakers', bands: [-6, -3, 2, 3, 1, 0, 1, 2, 2, 1], preamp: -3},
  {name: 'Clear voices', bands: [-4, -3, -1, 0, 1, 3, 3, 2, 0, 0], preamp: -3},
  {name: 'Loud room', bands: [4, 3, 1, 0, -1, -1, 1, 2, 3, 3], preamp: -4},
  {name: 'Soft highs', bands: [0, 0, 0, 0, 0, 0, -1, -3, -5, -6], preamp: 0},
];

const within = (value: unknown, low: number, high: number, plain: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : plain;

/** Always all the pads, with something usable on each. */
export function padsOf(s: Pick<AppSettings, 'pads'>): DjPad[] {
  return PADS.map((plain, i) => {
    const saved = s.pads[i] ?? {};
    return {
      name: typeof saved.name === 'string' && saved.name.trim() !== '' ? saved.name : plain.name,
      color: PAD_COLORS.includes(saved.color ?? '') ? saved.color! : plain.color,
      sound: typeof saved.sound === 'string' && saved.sound !== '' ? saved.sound : plain.sound,
      volume: within(saved.volume, 0, 1, plain.volume),
      play: saved.play === 'repeat' ? 'repeat' : 'once',
      onBeat: saved.onBeat !== false,
    };
  });
}

export function setPad(s: Pick<AppSettings, 'pads'>, index: number, patch: Partial<DjPad>): DjPad[] {
  return padsOf(s).map((pad, i) => (i === index ? {...pad, ...patch} : pad));
}

export function equalOf(s: Pick<AppSettings, 'equal'>): Equal {
  const bands: unknown[] = Array.isArray(s.equal.bands) ? s.equal.bands : [];
  return {
    on: s.equal.on === true,
    bands: BANDS.map((_, i) => within(bands[i], -MOST_DB, MOST_DB, 0)),
    preamp: within(s.equal.preamp, -MOST_DB, MOST_DB, 0),
  };
}
