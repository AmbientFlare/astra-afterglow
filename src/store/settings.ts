import {VISUALS, type AppSettings} from '../contracts';
import {createStore, type Store} from './store';

export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const SETTINGS_KEY = 'afterglow.settings';

export const DEFAULTS: AppSettings = {
  homeLook: 'familiar',
  playerLook: 'big',
  visual: 'kaleidoscope',
  light: 'medium',
  changeVisual: 'song',
  pictures: 'album',
  feel: 'normal',
  crossfadeSec: 6,
  evenVolume: 'auto',
  volume: 1,
  outputId: '',
  whenQueueEnds: 'similar',
  discover: 'mix',
  mixStyle: 'auto',
  autoDj: true,
  phonesId: '',
  midi: false,
  midiLearned: {},
  looks: [],
  lookId: '',
  clipNoticeSeen: false,
  rotation: ['kaleidoscope', 'clipmix', 'melt', 'projection', 'liquid', 'fractal', 'equalizer', 'fanart', 'vinyl'],
  tweaks: {},
  folders: [],
  picturesFrom: 'all',
  songPictures: [],
  findLyrics: true,
  pads: [],
  equal: {on: false, bands: [], preamp: 0},
  loopBeats: 4,
  grabBeats: 4,
  djLevel: 'simple',
  amounts: {},
  echoBeats: 0.75,
  keepPitch: false,
  links: {},
  keys: {},
};

export const SHORTEST_MIX = 8;
export const LONGEST_MIX = 20;
/** The short fade between two whole songs. */
export const WHOLE_MIX = 3;

/** Off, or 8 to 20 seconds. Shorter times saved by earlier versions become 8. */
export function mixSeconds(saved: number): number {
  return saved > 0 ? Math.min(LONGEST_MIX, Math.max(SHORTEST_MIX, saved)) : 0;
}

/** The longest a mix can take with these settings. */
export const mostMix = (s: Pick<AppSettings, 'mixStyle' | 'crossfadeSec'>): number =>
  s.mixStyle === 'auto' ? LONGEST_MIX : s.mixStyle === 'whole' ? WHOLE_MIX : mixSeconds(s.crossfadeSec);

const ONE_OF: Partial<Record<keyof AppSettings, readonly string[]>> = {
  homeLook: ['familiar', 'big'],
  playerLook: ['familiar', 'big'],
  visual: VISUALS.map((one) => one.id),
  light: ['dim', 'medium', 'bright'],
  changeVisual: ['never', 'song', 'minutes'],
  pictures: ['album', 'artist'],
  feel: ['calm', 'normal', 'wild'],
  evenVolume: ['auto', 'off'],
  whenQueueEnds: ['repeat', 'similar', 'stop'],
  mixStyle: ['auto', 'set', 'whole'],
  djLevel: ['simple', 'advanced'],
  discover: ['familiar', 'mix', 'adventurous'],
};

/** Leaves out what cannot be right, so that one damaged value never breaks a screen. */
function sound(saved: Partial<AppSettings>): Partial<AppSettings> {
  const right = Object.entries(saved).filter(([name, value]) => {
    const key = name as keyof AppSettings;
    const plain: unknown = DEFAULTS[key];
    if (value === null || typeof value !== typeof plain || Array.isArray(value) !== Array.isArray(plain)) return false;
    if (Array.isArray(value) && key !== 'rotation') return value.every((one) => one !== null && typeof one === 'object');
    return ONE_OF[key]?.includes(value as string) ?? true;
  });
  return Object.fromEntries(right);
}

/** Reads saved settings. Anything that is not a plain JSON object is ignored. */
function load(kv: KeyValue): AppSettings {
  const raw = kv.getItem(SETTINGS_KEY);
  if (raw === null) {
    return {...DEFAULTS};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const {since, ...saved} = parsed as Partial<AppSettings> & {since?: number};
      // 'repeat' used to be the standard choice, so there it was not really chosen.
      if (since === undefined && saved.whenQueueEnds === 'repeat') delete saved.whenQueueEnds;
      // Somebody who picked a length, or no mixing at all, keeps it.
      if (saved.mixStyle === undefined && typeof saved.crossfadeSec === 'number' && saved.crossfadeSec !== DEFAULTS.crossfadeSec) saved.mixStyle = 'set';
      const good = {...DEFAULTS, ...sound(saved)};
      return {...good, volume: Math.min(1, Math.max(0, good.volume))};
    }
  } catch {
    // Damaged saved settings are ignored; the defaults are used.
  }
  return {...DEFAULTS};
}

/** A Store backed by key-value storage: every change is saved right away. */
export function createSettings(kv: KeyValue): Store<AppSettings> {
  const store = createStore<AppSettings>(load(kv));
  const baseSet = store.set;
  return {
    get: store.get,
    subscribe: store.subscribe,
    set(patch: Partial<AppSettings>) {
      baseSet(patch);
      try {
        kv.setItem(SETTINGS_KEY, JSON.stringify({...store.get(), since: 2}));
      } catch {
        // No room left: the change still counts until the window closes.
      }
    },
  };
}