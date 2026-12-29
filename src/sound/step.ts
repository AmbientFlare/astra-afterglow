import type {Deck} from './deck';
import type {MixPlan} from './mixPlan';

/** After the mix the song goes back to its own speed this slowly, so nobody hears it. */
export const EASE_MS = 12_000;
/** Further apart than this, somebody skipped: stop chasing. */
const LOST_MS = 400;
const CLOSE_MS = 4;

/** Keeps two songs beating together while they mix. */
export interface Step {
  /** Before anybody hears the new song it may be pulled hard, afterwards only gently. `pace` is the speed of the old song. */
  hold(old: Deck, next: Deck, plan: MixPlan, heard: boolean, pace?: number): void;
  /** Somebody turns the speed by hand. */
  turn(deck: Deck, to: number): void;
  /** Lets a song drift back to its own speed. */
  ease(deck: Deck, nowMs: number): void;
  release(deck: Deck, nowMs: number): void;
  reset(): void;
  /** The speed of the song that is in step. */
  rate(): number;
}

export function createStep(): Step {
  let rate = 1;
  let from = 1;
  let since = 0;
  /** Player clocks tremble by a few ms, so the gap is averaged. */
  let gap: number | null = null;
  const set = (deck: Deck, to: number): void => {
    if (to === rate) return;
    rate = to;
    deck.speed(to);
  };
  return {
    rate: () => rate,
    turn(deck, to) {
      gap = null;
      set(deck, to);
    },
    hold(old, next, plan, heard, pace = 1) {
      const behind = (old.positionMs() - plan.outMs) * plan.rate - (next.positionMs() - plan.inMs);
      if (Math.abs(behind) > LOST_MS) return;
      gap = gap === null ? behind : gap + (behind - gap) * 0.3;
      const most = heard ? 0.004 : 0.1;
      const pull = Math.abs(gap) < CLOSE_MS ? 0 : Math.max(-most, Math.min(most, gap / (heard ? 2000 : 400)));
      // Steps too small to matter are left out, since each one disturbs the sound a little.
      const to = Math.round(plan.rate * pace * (1 + pull) * 1000) / 1000;
      set(next, pull === 0 ? plan.rate * pace : to);
    },
    release(deck, nowMs) {
      since = nowMs;
      from = rate;
      gap = null;
      set(deck, rate);
    },
    ease(deck, nowMs) {
      if (rate === 1) return;
      const at = Math.min(1, (nowMs - since) / EASE_MS);
      set(deck, at >= 1 ? 1 : Math.round((from + (1 - from) * at) * 1000) / 1000);
    },
    reset() {
      rate = 1;
      from = 1;
      gap = null;
    },
  };
}
