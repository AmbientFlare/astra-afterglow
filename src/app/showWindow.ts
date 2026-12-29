import {createGamepads} from '../commands/gamepad';
import {createKeyboard} from '../commands/keyboard';
import {createPresses} from '../commands/presses';
import type {Command, ShowState} from '../contracts';
import {showLink, type Channel} from '../link/link';
import {HELLO_MS} from './control';
import {PAD_MS} from './input';

/** The show window: draws what it is told, and passes keys and buttons back. */
export function connectShowWindow(win: Window, channel: Channel, draw: (state: ShowState) => void): () => void {
  const doc = win.document;
  const link = showLink(channel, {state: draw});

  const fullscreen = (): void => {
    const change = doc.fullscreenElement
      ? doc.exitFullscreen?.()
      : doc.documentElement.requestFullscreen?.();
    // Browsers refuse when a controller asks.
    change?.catch(() => undefined);
  };
  const send = (command: Command): void => {
    if (command.name === 'fullscreen') fullscreen();
    else link.command(command);
  };
  const presses = createPresses(() => 'player', send);
  const keyboard = createKeyboard(presses, send);
  const pads = createGamepads(
    presses,
    () => win.navigator.getGamepads?.() ?? [],
    () => doc.hasFocus(),
  );

  const down = (e: KeyboardEvent): void => {
    if (keyboard.down(e)) e.preventDefault();
  };
  const noMenu = (e: Event): void => e.preventDefault();
  win.addEventListener('keydown', down);
  win.addEventListener('keyup', keyboard.up);
  win.addEventListener('blur', presses.reset);
  win.addEventListener('dblclick', fullscreen);
  // The browser's own menu would be on the wall.
  win.addEventListener('contextmenu', noMenu);
  const poll = setInterval(() => pads.poll(), PAD_MS);
  const hello = setInterval(() => link.hello(), HELLO_MS);

  return () => {
    win.removeEventListener('keydown', down);
    win.removeEventListener('keyup', keyboard.up);
    win.removeEventListener('blur', presses.reset);
    win.removeEventListener('dblclick', fullscreen);
    win.removeEventListener('contextmenu', noMenu);
    clearInterval(poll);
    clearInterval(hello);
    presses.reset();
    link.close();
  };
}
