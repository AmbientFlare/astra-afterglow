import type {Button, Command} from '../contracts';
import type {Presses} from './presses';

/** Keys that map to a Button and go through the tap/hold logic. */
const BUTTON_KEYS = new Map<string, Button>([
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
  ['Enter', 'ok'],
  ['m', 'menu'],
  ['ContextMenu', 'menu'],
  ['Backspace', 'back'],
  ['Escape', 'back'],
  ['BrowserBack', 'back'],
  [' ', 'playPause'],
  ['MediaPlayPause', 'playPause'],
  [',', 'prev'],
  ['.', 'next'],
  ['MediaRewind', 'prev'],
  ['MediaFastForward', 'next'],
  ['b', 'blackout'],
  ['f', 'fullscreen'],
]);

const ARROWS = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

/** Keys the browser needs for range, checkbox and radio inputs of its own. */
const CONTROL_KEYS = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'PageUp', 'PageDown']);

/** Input types the browser drives with its own keys. */
const CONTROL_TYPES = new Set<string>(['range', 'checkbox', 'radio']);

/** Caps Lock changes the case of single-letter keys; fold them so both work. */
export function fold(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/** Keys that send a command straight away, with no tap/hold logic. */
const DIRECT = new Map<string, Command>([
  ['/', {name: 'search'}],
  ['?', {name: 'help'}],
  ['PageUp', {name: 'visualPrev'}],
  ['PageDown', {name: 'visualNext'}],
]);

/** True for a key the design uses: a button, a direct command, or a digit. */
export function isTaken(key: string): boolean {
  return BUTTON_KEYS.has(key) || DIRECT.has(key) || /^[0-9]$/.test(key);
}

/** True for range, checkbox and radio inputs: the browser drives them. */
function isControlInput(target: EventTarget | null): boolean {
  const el = target as HTMLInputElement | null;
  if (el === null || typeof el.tagName !== 'string' || el.tagName.toLowerCase() !== 'input') {
    return false;
  }
  return CONTROL_TYPES.has(el.type);
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (el === null || typeof el.tagName !== 'string') {
    return false;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    // Range, checkbox and radio inputs are not text boxes: the browser
    // drives them with a few keys of its own, everything else is ours.
    return !CONTROL_TYPES.has((el as HTMLInputElement).type);
  }
  if (tag === 'textarea' || tag === 'select') {
    return true;
  }
  return el.isContentEditable === true;
}

/**
 * Keyboard events into button presses. `down` returns true when the key was
 * used, which is also how Task 8 knows to block the browser's own action.
 * Keys pressed with Ctrl, Alt or Meta are left alone; inside a text box only
 * Escape works; on range, checkbox and radio inputs the browser keeps the
 * arrows, Enter, Space and Page keys; a held key we use returns true but
 * sends nothing, except arrows, which repeat; single-letter keys work in
 * either case.
 */
export function createKeyboard(presses: Presses, send: (c: Command) => void): {
  down(e: KeyboardEvent): boolean;
  up(e: KeyboardEvent): void;
} {
  return {
    down(e: KeyboardEvent): boolean {
      if (e.ctrlKey || e.altKey || e.metaKey) {
        return false;
      }
      const key = fold(e.key);
      if (isControlInput(e.target) && CONTROL_KEYS.has(key)) {
        // The browser needs these keys to drive the control itself.
        return false;
      }
      if (isTyping(e.target) && e.key !== 'Escape') {
        return false;
      }
      if (e.repeat && !ARROWS.has(key)) {
        // Claim a held key we use so the browser action is blocked, send nothing.
        return isTaken(key);
      }
      const button = BUTTON_KEYS.get(key);
      if (button !== undefined) {
        presses.press(button);
        return true;
      }
      const direct = DIRECT.get(key);
      if (direct !== undefined) {
        send(direct);
        return true;
      }
      if (/^[0-9]$/.test(key)) {
        send({name: 'pickVisual', index: key === '0' ? 9 : Number(key) - 1});
        return true;
      }
      return false;
    },
    up(e: KeyboardEvent): void {
      const button = BUTTON_KEYS.get(fold(e.key));
      if (button !== undefined) {
        presses.release(button);
      }
    },
  };
}