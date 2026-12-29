import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import type {App} from '../src/app/app';
import {connectInput, PAD_MS} from '../src/app/input';
import type {Pad} from '../src/commands/gamepad';
import {fakeApp} from './fakeApp';

let app: App, off: () => void;

const key = (
  name: string,
  type = 'keydown',
  target: EventTarget = document.activeElement ?? document.body,
  init: KeyboardEventInit = {},
): KeyboardEvent => {
  const e = new KeyboardEvent(type, {key: name, bubbles: true, cancelable: true, ...init});
  target.dispatchEvent(e);
  return e;
};

/** happy-dom has no layout: give an element a fake box so it counts as visible. */
const layout = (el: HTMLElement, left: number, top = 0, width = 100, height = 40): void => {
  const rect = {left, top, width, height};
  Object.defineProperty(el, 'getClientRects', {value: () => [rect], configurable: true});
  Object.defineProperty(el, 'getBoundingClientRect', {value: () => rect, configurable: true});
};

const stubPads = (pads: Array<Pad | null>): void => {
  Object.defineProperty(window.navigator, 'getGamepads', {value: () => pads, configurable: true});
};
const unstubPads = (): void => {
  const nav = window.navigator as {getGamepads?: unknown};
  delete nav.getGamepads;
};

beforeEach(async () => { app = await fakeApp(); off = connectInput(window, app); });
afterEach(() => {
  off();
  app.player.stop();
  document.body.replaceChildren();
  unstubPads();
  vi.useRealTimers();
});

// ---------- Fix 1: controllers work when readPads is not passed ----------

test('fix 1: a controller acts when connectInput is called without readPads', () => {
  vi.useFakeTimers();
  off();
  off = connectInput(window, app);
  const pressed: Pad = {index: 0, connected: true, buttons: Array.from({length: 16}, (_, i) => ({pressed: i === 8}))};
  stubPads([pressed]);
  vi.advanceTimersByTime(PAD_MS);
  // Button 8 is the blackout button.
  expect(app.view.get().black).toBe(true);
});

test('fix 1: a browser without getGamepads gets an empty pad list, and nothing breaks', () => {
  vi.useFakeTimers();
  off();
  off = connectInput(window, app);
  expect(typeof (window.navigator as {getGamepads?: unknown}).getGamepads).toBe('undefined');
  vi.advanceTimersByTime(PAD_MS * 3);
  expect(app.view.get().black).toBe(false);
});

// ---------- Fix 2: range, checkbox and radio inputs ----------

test('fix 2: on range, checkbox and radio inputs only arrows, Enter, Space and Page keys go to the browser', () => {
  for (const type of ['range', 'checkbox', 'radio']) {
    const el = document.createElement('input');
    el.type = type;
    document.body.append(el);
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'PageUp', 'PageDown']) {
      expect(key(k, 'keydown', el).defaultPrevented).toBe(false);
    }
    // Keys we do not use are still left alone.
    expect(key('q', 'keydown', el).defaultPrevented).toBe(false);
    // Every other key we use works there.
    expect(key('b', 'keydown', el).defaultPrevented).toBe(true);
    expect(key('m', 'keydown', el).defaultPrevented).toBe(true);
    expect(app.view.get().menu).toBe('visual');
    expect(key('f', 'keydown', el).defaultPrevented).toBe(true);
    expect(key('3', 'keydown', el).defaultPrevented).toBe(true);
    expect(key('Backspace', 'keydown', el).defaultPrevented).toBe(true);
    el.remove();
  }
  expect(app.view.get().black).toBe(true);
  // The last Backspace closed the menu the last "m" had opened.
  expect(app.view.get().menu).toBe(null);
  expect(app.settings.get().visual).toBe('melt');
});

test('fix 2: text boxes and selects stay as they are: only Escape works', () => {
  const text = document.createElement('input');
  const select = document.createElement('select');
  document.body.append(text, select);
  for (const el of [text, select]) {
    expect(key('b', 'keydown', el).defaultPrevented).toBe(false);
    expect(key('ArrowLeft', 'keydown', el).defaultPrevented).toBe(false);
    expect(key('Escape', 'keydown', el).defaultPrevented).toBe(true);
  }
  expect(app.view.get().black).toBe(false);
});

// ---------- Fix 3: menus and dialogs keep the focus inside ----------

test('fix 3: arrows stay inside the last open menu', () => {
  const outer = document.createElement('button');
  layout(outer, 0);
  const first = document.createElement('div');
  first.setAttribute('role', 'menu');
  layout(first, 100);
  const f1 = document.createElement('button');
  layout(f1, 110);
  const f2 = document.createElement('button');
  layout(f2, 210);
  first.append(f1, f2);
  const last = document.createElement('div');
  last.setAttribute('role', 'menu');
  layout(last, 300);
  const l1 = document.createElement('button');
  layout(l1, 310);
  const l2 = document.createElement('button');
  layout(l2, 410);
  last.append(l1, l2);
  document.body.append(outer, first, last);

  // With nothing focused, the first arrow focuses the last menu's first item.
  key('ArrowRight');
  expect(document.activeElement).toBe(l1);
  key('ArrowRight');
  expect(document.activeElement).toBe(l2);
  // It cannot escape: no item of the last menu lies further right.
  key('ArrowRight');
  expect(document.activeElement).toBe(l2);
  // Focus outside the last menu: the next arrow brings it back to the first item.
  outer.focus();
  key('ArrowRight');
  expect(document.activeElement).toBe(l1);

  // Enter clicks the focused item of the last menu, and nothing else.
  const l1Clicks = vi.fn();
  const outerClicks = vi.fn();
  const f1Clicks = vi.fn();
  l1.addEventListener('click', l1Clicks);
  outer.addEventListener('click', outerClicks);
  f1.addEventListener('click', f1Clicks);
  l1.focus();
  key('Enter');
  key('Enter', 'keyup');
  expect(l1Clicks).toHaveBeenCalledOnce();
  expect(outerClicks).not.toHaveBeenCalled();
  expect(f1Clicks).not.toHaveBeenCalled();
  // With the focus outside the last menu, Enter clicks nothing.
  outer.focus();
  key('Enter');
  key('Enter', 'keyup');
  expect(outerClicks).not.toHaveBeenCalled();
  // Items of an earlier menu are outside the last one: Enter clicks nothing.
  f1.focus();
  key('Enter');
  key('Enter', 'keyup');
  expect(f1Clicks).not.toHaveBeenCalled();
});

test('fix 3: a role="dialog" keeps the focus inside the same way', () => {
  const outside = document.createElement('button');
  layout(outside, 0);
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  layout(dialog, 100);
  const d1 = document.createElement('button');
  layout(d1, 110);
  const d2 = document.createElement('button');
  layout(d2, 210);
  dialog.append(d1, d2);
  document.body.append(outside, dialog);

  key('ArrowRight');
  expect(document.activeElement).toBe(d1);
  key('ArrowRight');
  expect(document.activeElement).toBe(d2);
  key('ArrowRight');
  expect(document.activeElement).toBe(d2);

  const d2Clicks = vi.fn();
  const outsideClicks = vi.fn();
  d2.addEventListener('click', d2Clicks);
  outside.addEventListener('click', outsideClicks);
  key('Enter');
  key('Enter', 'keyup');
  expect(d2Clicks).toHaveBeenCalledOnce();
  expect(outsideClicks).not.toHaveBeenCalled();
  // With the focus outside the dialog, Enter clicks nothing.
  outside.focus();
  key('Enter');
  key('Enter', 'keyup');
  expect(outsideClicks).not.toHaveBeenCalled();
});

// ---------- Fix 4: disabled controls and fullscreen rejections ----------

test('fix 4: disabled buttons, inputs and selects are skipped', () => {
  const offButton = document.createElement('button');
  offButton.disabled = true;
  layout(offButton, 0);
  const onButton = document.createElement('button');
  layout(onButton, 100);
  const offInput = document.createElement('input');
  offInput.disabled = true;
  layout(offInput, 200);
  const offSelect = document.createElement('select');
  offSelect.disabled = true;
  layout(offSelect, 300);
  document.body.append(offButton, onButton, offInput, offSelect);

  // The arrows skip every disabled control and land on the enabled one.
  key('ArrowRight');
  expect(document.activeElement).toBe(onButton);
  key('ArrowRight');
  expect(document.activeElement).toBe(onButton);
  key('ArrowLeft');
  expect(document.activeElement).toBe(onButton);

  // Enter clicks the enabled button; the disabled ones stay silent.
  const onClicks = vi.fn();
  const offClicks = vi.fn();
  onButton.addEventListener('click', onClicks);
  offButton.addEventListener('click', offClicks);
  key('Enter');
  key('Enter', 'keyup');
  expect(onClicks).toHaveBeenCalledOnce();
  expect(offClicks).not.toHaveBeenCalled();
});

test('fix 4: rejected fullscreen promises are ignored', async () => {
  const rejections: unknown[] = [];
  const onUnhandled = (reason: unknown): void => {
    rejections.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);
  try {
    // requestFullscreen refuses.
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: () => Promise.reject(new Error('the browser refused')),
    });
    const off = connectInput(window, app);
    key('f');
    await new Promise((resolve) => setTimeout(resolve, 0));
    off();
    // exitFullscreen refuses too.
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.createElement('div'),
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: () => Promise.reject(new Error('the browser refused')),
    });
    const off2 = connectInput(window, app);
    key('f');
    await new Promise((resolve) => setTimeout(resolve, 0));
    off2();
    delete (document as { fullscreenElement?: unknown }).fullscreenElement;
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  // Nothing surfaced: the app keeps working and no rejection went unhandled.
  expect(rejections).toHaveLength(0);
  key('b');
  expect(app.view.get().black).toBe(true);
});

// ---------- Fix 5: Space must not click a focused button ----------

test('fix 5: Space keyup is prevented when its keydown was used', () => {
  const b = document.createElement('button');
  layout(b, 0);
  document.body.append(b);
  b.focus();
  // The keydown is claimed...
  expect(key(' ', 'keydown', b).defaultPrevented).toBe(true);
  // ...and so is the keyup, so the browser does not click the button.
  expect(key(' ', 'keyup', b).defaultPrevented).toBe(true);
  // In a text box Space is the browser's: both events are left alone.
  const text = document.createElement('input');
  document.body.append(text);
  expect(key(' ', 'keydown', text).defaultPrevented).toBe(false);
  expect(key(' ', 'keyup', text).defaultPrevented).toBe(false);
});