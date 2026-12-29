import type {Beat, SongShape} from './shape';

/** The next song runs silently for this long first, so it can be brought into step. */
export const LEAD_MS = 1000;
/** The pitch moves too, by up to a half tone. More than this sounds wrong, so those songs just crossfade. */
export const MOST_CHANGE = 0.06;

export interface MixPlan {
  /** Where the mix starts in the old song, and in the new one. */
  outMs: number;
  inMs: number;
  fadeMs: number;
  /** How fast the new song has to run to keep step. */
  rate: number;
}

/** How long songs mix when nothing is known about them. */
const USUAL_MS = 5000;
const within = (low: number, ms: number, high: number): number => Math.min(high, Math.max(low, ms));

/** How much faster or slower the new song has to run. One of them may have been counted at half or double speed. */
export function rateFor(last: Beat, first: Beat): number {
  return [1, 2, 0.5]
    .map((times) => (first.everyMs / last.everyMs) * times)
    .reduce((a, b) => (Math.abs(Math.log(b)) < Math.abs(Math.log(a)) ? b : a));
}

/** A mix on the beat may be long where the songs leave room for it, but not when one has to bend far. */
export function beatFade(old: SongShape, next: SongShape): number {
  const room = within(8000, Math.max(old.calmOut ?? 0, next.calmIn ?? 0), 20_000);
  if (old.last === null || next.first === null) return room;
  return Math.abs(rateFor(old.last, next.first) - 1) > MOST_CHANGE / 2 ? Math.min(room, 10_000) : room;
}

/** Without a shared beat long mixes sound messy: follow the way the old song ends. */
export function plainFade(old: SongShape | null | undefined, next: SongShape | null | undefined): number {
  if (!old || !next) return USUAL_MS;
  const calm = old.calmOut ?? 0;
  if (calm >= 1500) return within(3000, calm, 8000);
  // A hard ending: straight into a song that starts at once, or gently into one that builds up.
  return (next.calmIn ?? 0) < 1500 ? 1000 : 3000;
}

/** The first beat of a bar at or after `ms`. */
const barFrom = (atMs: number, barMs: number, ms: number): number => atMs + Math.ceil((ms - atMs) / barMs) * barMs;

/** Lays the first bars of the new song over the last bars of the old one, or null when they do not fit. */
export function planMix(old: SongShape, next: SongShape, fadeMs: number): MixPlan | null {
  const {last} = old;
  const {first} = next;
  if (last === null || first === null || fadeMs <= 0) return null;
  const rate = rateFor(last, first);
  if (Math.abs(rate - 1) > MOST_CHANGE) return null;
  const bar = last.everyMs * 4;
  const fade = Math.max(1, Math.round(fadeMs / bar)) * bar;
  const outMs = barFrom(last.atMs, bar, old.endMs - fade - bar + 1);
  const inMs = barFrom(first.atMs, first.everyMs * 4, Math.max(next.startMs - 60, LEAD_MS * rate));
  if (outMs < old.startMs + LEAD_MS || next.endMs - inMs < fade * 2) return null;
  return {outMs, inMs, fadeMs: fade, rate};
}
