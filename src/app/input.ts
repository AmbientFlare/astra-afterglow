import type {Command, Mode} from '../contracts';
import {createGamepads, type Pad} from '../commands/gamepad';
import {createKeyboard, fold, isTyping} from '../commands/keyboard';
import {createPresses} from '../commands/presses';
import type {App} from './app';
import {actionFor} from './djActions';
import {pickNext, type Box, type Direction} from './focus';
import {runCommand, type Hands} from './run';

/** How often the gamepads are polled, in milliseconds. */
export const PAD_MS = 50;

const FOCUSABLE = 'button, a, input, select, [tabindex="0"]';

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return {left: r.left, top: r.top, width: r.width, height: r.height};
}

/** The visible buttons, links, inputs, selects and tabindex="0" items. */
function focusables(doc: Document): HTMLElement[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => visible(el) && isEnabled(el));
}

function visible(el: HTMLElement): boolean {
  const rects = typeof el.getClientRects === 'function' ? el.getClientRects() : [];
  return rects.length > 0;
}

/** Disabled buttons, inputs and selects never take the focus. */
function isEnabled(el: HTMLElement): boolean {
  return (el as { disabled?: unknown }).disabled !== true;
}

/** A refused fullscreen request is the browser's business; never let it surface. */
function hush(promise: Promise<void> | undefined): void {
  if (promise !== undefined) {
    void promise.catch(() => undefined);
  }
}

/**
 * The last menu or dialog on screen, or null. While one is up, the arrows and
 * Enter only move among and click its own items.
 */
function overlay(doc: Document): HTMLElement | null {
  const all = Array.from(doc.querySelectorAll<HTMLElement>('[role="menu"], [role="dialog"]'));
  for (let i = all.length - 1; i >= 0; i--) {
    if (visible(all[i])) return all[i];
  }
  return null;
}

/**
 * Wires the window's keyboard, focus and gamepads to the app. Returns the
 * function that takes it all apart again. The player mode is only for the bare
 * player: the player page on top and no menu over it.
 */
export function connectInput(
  win: Window,
  app: App,
  readPads: () => Array<Pad | null> = () => {
    // Without this the controllers would never be read: use the browser's own
    // gamepads when it has them, and an empty list when it does not.
    const nav = win.navigator as {getGamepads?: () => Array<Pad | null>};
    return typeof nav.getGamepads === 'function' ? nav.getGamepads() : [];
  },
): () => void {
  const doc = win.document;

  const mode = (): Mode => {
    const stack = app.view.get().stack;
    const top = stack[stack.length - 1];
    return top.name === 'player' && app.view.get().menu === null ? 'player' : 'browse';
  };

  // Move the focus to the nearest item in that direction; with nothing focused
  // yet, the first item gets it. While a menu or dialog is up, only its own
  // items take part, and focus from outside comes back to its first item.
  const move = (direction: Direction): void => {
    const trap = overlay(doc);
    const found = focusables(doc);
    const els = trap === null ? found : found.filter((el) => trap.contains(el));
    if (els.length === 0) return;
    const active = doc.activeElement;
    const at = active instanceof HTMLElement ? els.indexOf(active) : -1;
    if (at < 0) {
      els[0].focus();
      return;
    }
    // A list may be moving this item instead of the focus.
    if (!els[at].dispatchEvent(new CustomEvent('nudge', {detail: direction, bubbles: true, cancelable: true}))) return;
    const boxes = els.map(boxOf);
    const next = pickNext(boxes[at], boxes, direction);
    if (next >= 0) els[next].focus();
  };

  const choose = (): void => {
    const trap = overlay(doc);
    if (trap !== null) {
      // Only items of the open menu or dialog can be clicked; with the focus
      // outside it, Enter clicks nothing.
      const active = doc.activeElement;
      if (active instanceof HTMLElement && trap.contains(active) && active !== doc.body) {
        active.click();
      }
      return;
    }
    if (mode() === 'player') {
      app.view.set({menu: 'visual'});
      return;
    }
    const active = doc.activeElement;
    if (active instanceof HTMLElement && active !== doc.body && active !== doc.documentElement) {
      active.click();
    }
  };

  const hands: Hands = {
    choose,
    move,
    fullscreen: () => {
      // Best effort: the environment may not have fullscreen at all, and a
      // refused request is the browser's business, not ours.
      try {
        if (doc.fullscreenElement != null) hush(doc.exitFullscreen?.());
        else hush(doc.documentElement.requestFullscreen?.());
      } catch {
        // Stay as we are.
      }
    },
  };

  // Holding Enter on a song in a list means that song. The list answers a
  // right-click already, so ask it the same way.
  const songInFocus = (): boolean => {
    const active = doc.activeElement;
    if (mode() === 'player' || overlay(doc) !== null || active === null) return false;
    return !active.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
  };

  const send = (command: Command): void => {
    if (command.name === 'songOptions' && songInFocus()) return;
    runCommand(app, command, hands);
  };
  const presses = createPresses(mode, send);
  const keyboard = createKeyboard(presses, send);
  const pads = createGamepads(presses, readPads, () => doc.hasFocus());

  /** The DJ keys only work where the music is being looked after, so a stray letter elsewhere does nothing. */
  const djKey = (e: KeyboardEvent): boolean => {
    const {stack, menu} = app.view.get();
    const at = stack[stack.length - 1].name;
    if (app.dj === null || menu !== null || (at !== 'event' && at !== 'player')) return false;
    if (e.ctrlKey || e.altKey || e.metaKey || isTyping(e.target)) return false;
    const action = actionFor(app, fold(e.key));
    if (action !== undefined && !e.repeat) action.run(app);
    return action !== undefined;
  };

  // Space activates a focused button on keyup, so when the keydown was
  // claimed the matching keyup is claimed too.
  let spaceClaimed = false;
  const onKeyDown = (e: Event): void => {
    const ke = e as KeyboardEvent;
    // A key we use is claimed, so the browser's own action cannot double it.
    if (djKey(ke)) {
      e.preventDefault();
    } else if (keyboard.down(ke)) {
      e.preventDefault();
      if (ke.key === ' ') spaceClaimed = true;
    } else if (ke.key === ' ') {
      spaceClaimed = false;
    }
  };
  const onKeyUp = (e: Event): void => {
    const ke = e as KeyboardEvent;
    if (ke.key === ' ' && spaceClaimed) {
      e.preventDefault();
      spaceClaimed = false;
    }
    keyboard.up(ke);
  };
  const onBlur = (): void => {
    // A key held while the window loses focus must not keep acting.
    spaceClaimed = false;
    presses.reset();
  };
  const onBeforeUnload = (e: Event): void => {
    const phase = app.player.getState().phase;
    if (phase === 'playing' || phase === 'loading' || phase === 'reconnecting') {
      e.preventDefault();
    }
  };

  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', onBlur);
  win.addEventListener('beforeunload', onBeforeUnload);
  const poll = setInterval(() => pads.poll(), PAD_MS);

  return () => {
    win.removeEventListener('keydown', onKeyDown);
    win.removeEventListener('keyup', onKeyUp);
    win.removeEventListener('blur', onBlur);
    win.removeEventListener('beforeunload', onBeforeUnload);
    clearInterval(poll);
    presses.reset();
  };
}