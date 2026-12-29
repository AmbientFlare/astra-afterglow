import type {Button} from '../contracts';
import type {Presses} from './presses';

export type Pad = {
  index: number;
  connected: boolean;
  buttons: ReadonlyArray<{pressed: boolean}>;
};

/** Standard gamepad button numbers to Buttons. */
const BUTTONS = new Map<number, Button>([
  [0, 'ok'],
  [1, 'back'],
  [2, 'playPause'],
  [3, 'menu'],
  [4, 'prev'],
  [5, 'next'],
  [8, 'blackout'],
  [9, 'fullscreen'],
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
]);

/**
 * Polls gamepads and turns changed buttons into presses. Only edges act, so a
 * held button acts once. When the window is not focused, or a pad disappears
 * while a button is down, presses are reset once; a button already down when
 * focus returns is ignored until it is let go and pressed again.
 */
export function createGamepads(
  presses: Presses,
  read: () => Array<Pad | null>,
  focused: () => boolean,
): {poll(): void} {
  const last: Array<Set<Button>> = [];
  let wasFocused = focused();

  const heldOf = (pad: Pad | null): Set<Button> => {
    const held = new Set<Button>();
    if (pad !== null && pad.connected) {
      pad.buttons.forEach((b, i) => {
        const button = BUTTONS.get(i);
        if (b.pressed && button !== undefined) {
          held.add(button);
        }
      });
    }
    return held;
  };

  return {
    poll() {
      const focusedNow = focused();
      const lostFocus = !focusedNow && wasFocused;
      wasFocused = focusedNow;
      const cur = read();
      let padGone = false;
      const pressed: Button[] = [];
      const released: Button[] = [];

      cur.forEach((pad, i) => {
        const prev = last[i] ?? new Set<Button>();
        const now = heldOf(pad);
        last[i] = now;
        if ((pad === null || !pad.connected) && prev.size > 0) {
          padGone = true;
        }
        if (!focusedNow) {
          return;
        }
        for (const b of prev) {
          if (!now.has(b)) {
            released.push(b);
          }
        }
        for (const b of now) {
          if (!prev.has(b)) {
            pressed.push(b);
          }
        }
      });

      if (lostFocus || padGone) {
        presses.reset();
        return;
      }
      for (const b of pressed) {
        presses.press(b);
      }
      for (const b of released) {
        presses.release(b);
      }
    },
  };
}