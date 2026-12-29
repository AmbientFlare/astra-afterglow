import type {Knobs, ShowState} from '../contracts';
import {controlLink, type Channel} from '../link/link';
import type {App} from './app';
import {picturesFor} from './pictures';
import {runCommand, type Hands} from './run';

/** Both windows use this name to find each other. */
export const CHANNEL = 'afterglow-show';
/** How often the show window says it is there. */
export const HELLO_MS = 2000;
/** Silent this long, the show window must have crashed. */
export const GONE_MS = 10_000;

/** The sliders in the middle: the visual as it was made. */
export const PLAIN_KNOBS: Knobs = [0.5, 0.5, 0.5, 0.5];

export function showState(app: App): ShowState {
  const {visual, looks, lookId, light, feel, tweaks} = app.settings.get();
  return {
    visual,
    knobs: looks.find((look) => look.id === lookId)?.knobs ?? tweaks[visual] ?? PLAIN_KNOBS,
    light,
    feel,
    black: app.view.get().black,
    playing: app.player.getState().phase === 'playing',
    ...picturesFor(app),
  };
}

/** Keeps the show window up to date and does what it asks. Returns a function that ends it. */
export function connectShow(app: App, channel: Channel): () => void {
  // Menus open here, never on the wall. Moving and full screen are the show's own.
  const hands: Hands = {
    choose: () => app.view.set({menu: 'visual'}),
    move: () => undefined,
    fullscreen: () => undefined,
  };
  let heard = 0;
  const setOpen = (showOpen: boolean): void => {
    if (app.view.get().showOpen !== showOpen) app.view.set({showOpen});
  };
  const link = controlLink(channel, {
    state: () => showState(app),
    command: (command) => runCommand(app, command, hands),
    problem: app.notify,
    open: (isOpen) => {
      heard = Date.now();
      setOpen(isOpen);
    },
  });
  let last = '';
  const push = (): void => {
    const now = JSON.stringify(showState(app));
    if (now === last) return;
    last = now;
    link.push();
  };
  push();
  const offs = [app.settings.subscribe(push), app.view.subscribe(push), app.pictures.subscribe(push), app.player.subscribe(push)];
  const timer = setInterval(() => {
    if (Date.now() - heard > GONE_MS) setOpen(false);
  }, HELLO_MS);
  return () => {
    clearInterval(timer);
    for (const off of offs) off();
    link.close();
  };
}
