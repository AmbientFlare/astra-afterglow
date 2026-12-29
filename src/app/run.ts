import type {Command, QueueEnd} from '../contracts';
import {VISUALS} from '../contracts';
import type {Player, RoomLight} from '../shared';
import type {App} from './app';
import {rotationOf, stepInRotation} from './rotation';

/** How far one scrub jumps, in milliseconds. */
export const SCRUB_MS = 10_000;

/** The focus part of a command: the app does not know which screen is up. */
export interface Hands {
  choose(): void;
  move(direction: 'left' | 'right' | 'up' | 'down'): void;
  fullscreen(): void;
}

const LIGHTS: RoomLight[] = ['dim', 'medium', 'bright'];

function stepVisual(app: App, dir: number): void {
  const settings = app.settings.get();
  // A new visual leaves the saved look behind.
  app.settings.set({visual: stepInRotation(rotationOf(settings), settings.visual, dir), lookId: ''});
}

function stepLight(app: App, dir: number): void {
  const at = LIGHTS.indexOf(app.settings.get().light);
  const next = LIGHTS[Math.min(LIGHTS.length - 1, Math.max(0, at + dir))];
  app.settings.set({light: next});
}

export function applyQueueEnd(player: Player, when: QueueEnd): void {
  if (when === 'repeat') {
    player.setRepeat('all');
    player.setMoreLikeThis(false);
  } else if (when === 'similar') {
    player.setRepeat('off');
    player.setMoreLikeThis(true);
  } else {
    player.setRepeat('off');
    player.setMoreLikeThis(false);
  }
}

export function runCommand(app: App, command: Command, hands: Hands): void {
  switch (command.name) {
    case 'visualPrev':
      stepVisual(app, -1);
      break;
    case 'visualNext':
      stepVisual(app, 1);
      break;
    case 'pickVisual': {
      const visual = VISUALS[command.index ?? -1];
      if (visual !== undefined) app.settings.set({visual: visual.id, lookId: ''});
      break;
    }
    case 'lightUp':
      stepLight(app, 1);
      break;
    case 'lightDown':
      stepLight(app, -1);
      break;
    case 'blackout':
      app.view.set({black: !app.view.get().black});
      break;
    case 'songOptions':
      // The song playing now; right-click names another song itself.
      app.view.set({menu: 'song', menuSong: null});
      break;
    case 'visualOptions':
      app.view.set({menu: 'visual'});
      break;
    case 'help':
      app.view.set({menu: 'help'});
      break;
    case 'back':
      if (app.view.get().menu !== null) app.view.set({menu: null});
      else app.back();
      break;
    case 'choose':
      hands.choose();
      break;
    case 'fullscreen':
      hands.fullscreen();
      break;
    case 'focusLeft':
      hands.move('left');
      break;
    case 'focusRight':
      hands.move('right');
      break;
    case 'focusUp':
      hands.move('up');
      break;
    case 'focusDown':
      hands.move('down');
      break;
    case 'toggle':
      app.player.toggle();
      break;
    case 'songPrev':
      app.player.previous();
      break;
    case 'songNext':
      app.player.next();
      break;
    case 'scrubBack':
      app.player.seek(app.player.position().positionMs - SCRUB_MS);
      break;
    case 'scrubForward':
      app.player.seek(app.player.position().positionMs + SCRUB_MS);
      break;
    case 'search':
      app.go({name: 'search'});
      break;
  }
}