import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import type {App} from '../src/app/app';
import {connectInput} from '../src/app/input';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';

let app: App, off: () => void;
const key = (name: string, type = 'keydown') => {
  const e = new KeyboardEvent(type, {key: name, bubbles: true, cancelable: true});
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
};
beforeEach(async () => { app = await fakeApp(); off = connectInput(window, app, () => []); });
afterEach(() => { off(); app.player.stop(); document.body.replaceChildren(); vi.useRealTimers(); });

test('arrows change the visual only on the bare player', () => {
  key('ArrowRight'); expect(app.settings.get().visual).toBe('kaleidoscope');
  app.go({name: 'player'});
  expect(key('ArrowRight').defaultPrevented).toBe(true); expect(app.settings.get().visual).toBe('clipmix');
  app.view.set({menu: 'song'});
  key('ArrowRight'); expect(app.settings.get().visual).toBe('clipmix');
});
test('Enter presses the focused item once, and on the bare player opens the visual menu', () => {
  const b = document.createElement('button'), pressed = vi.fn();
  b.onclick = pressed; document.body.append(b); b.focus();
  expect(key('Enter').defaultPrevented).toBe(true); key('Enter', 'keyup');
  expect(pressed).toHaveBeenCalledOnce();
  app.go({name: 'player'});
  key('Enter'); key('Enter', 'keyup');
  expect(app.view.get().menu).toBe('visual');
});
test('a key held while the window loses focus does not keep scrubbing', () => {
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  vi.useFakeTimers();
  key('.'); window.dispatchEvent(new Event('blur')); vi.advanceTimersByTime(3000);
  expect(app.player.getState().index).toBe(0);
  expect(app.player.position().positionMs).toBeLessThan(5000);
});
test('closing asks first only while music is playing', () => {
  const close = () => { const e = new Event('beforeunload', {cancelable: true}); window.dispatchEvent(e); return e.defaultPrevented; };
  expect(close()).toBe(false);
  app.player.play(songs, {context: {type: 'songs', name: 'x'}});
  expect(close()).toBe(true);
  app.player.pause();
  expect(close()).toBe(false);
});
