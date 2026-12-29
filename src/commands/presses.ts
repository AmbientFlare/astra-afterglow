import type {Button, Command, CommandName, Mode} from '../contracts';

export const HOLD_MS = 550;
export const REPEAT_MS = 220;

export interface Presses {
  press(b: Button): void;
  release(b: Button): void;
  reset(): void;
}

type Timer = ReturnType<typeof setTimeout>;

interface Waiter {
  hold: Timer;
  repeat?: Timer;
}

/** What an instant button sends when it is pressed, in the current mode. */
function instantCommand(b: Button, m: Mode): Command | null {
  switch (b) {
    case 'menu':
      return {name: 'visualOptions'};
    case 'back':
      return {name: 'back'};
    case 'playPause':
      return {name: 'toggle'};
    case 'blackout':
      return {name: 'blackout'};
    case 'fullscreen':
      return {name: 'fullscreen'};
    case 'left':
      return m === 'browse' ? {name: 'focusLeft'} : {name: 'visualPrev'};
    case 'right':
      return m === 'browse' ? {name: 'focusRight'} : {name: 'visualNext'};
    case 'up':
      return m === 'browse' ? {name: 'focusUp'} : {name: 'lightUp'};
    case 'down':
      return m === 'browse' ? {name: 'focusDown'} : {name: 'lightDown'};
    default:
      return null;
  }
}

/** What a waiting button sends when it is let go before HOLD_MS. */
function tapCommand(b: Button): Command | null {
  switch (b) {
    case 'ok':
      return {name: 'choose'};
    case 'prev':
      return {name: 'songPrev'};
    case 'next':
      return {name: 'songNext'};
    default:
      return null;
  }
}

/**
 * Turns raw button presses into commands. `ok`, `prev` and `next` wait:
 * let go early they tap, held to HOLD_MS they hold. Every other button acts
 * on press. `reset` clears all timers and sends nothing.
 */
export function createPresses(mode: () => Mode, send: (c: Command) => void): Presses {
  const waiters = new Map<Button, Waiter>();
  const holding = new Set<Button>();

  const clear = (b: Button): void => {
    const w = waiters.get(b);
    if (w === undefined) {
      return;
    }
    clearTimeout(w.hold);
    if (w.repeat !== undefined) {
      clearInterval(w.repeat);
    }
    waiters.delete(b);
  };

  const fire = (name: CommandName): void => {
    send({name});
  };

  const onHold = (b: Button): void => {
    const w = waiters.get(b);
    if (w === undefined) {
      return;
    }
    holding.add(b);
    if (b === 'ok') {
      fire('songOptions');
      return;
    }
    const name: CommandName = b === 'prev' ? 'scrubBack' : 'scrubForward';
    fire(name);
    w.repeat = setInterval(() => fire(name), REPEAT_MS);
  };

  return {
    press(b: Button) {
      if (b === 'ok' || b === 'prev' || b === 'next') {
        clear(b);
        holding.delete(b);
        waiters.set(b, {hold: setTimeout(() => onHold(b), HOLD_MS)});
        return;
      }
      const command = instantCommand(b, mode());
      if (command !== null) {
        send(command);
      }
    },
    release(b: Button) {
      const w = waiters.get(b);
      if (w === undefined) {
        return;
      }
      clear(b);
      const wasHolding = holding.delete(b);
      if (!wasHolding) {
        const tap = tapCommand(b);
        if (tap !== null) {
          send(tap);
        }
      }
    },
    reset() {
      for (const b of [...waiters.keys()]) {
        clear(b);
      }
      holding.clear();
    },
  };
}