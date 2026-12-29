import type {Link, LinkFrom} from '../contracts';
import {createStore} from '../store/store';
import type {Hearing} from '../sound/output';
import type {App} from './app';
import {runCommand} from './run';

/** What a button can do to the visuals, for a DJ who wants them to answer. */
export const LINK_FROM: Record<LinkFrom, string> = {pad: 'A sound pad', drop: 'The drop', loop: 'A loop', mix: 'A new song by Mix now'};
export const LINKS: Record<Link, string> = {none: 'Nothing', push: 'A push, like a beat', next: 'The next visual'};
const USUAL: Record<LinkFrom, Link> = {pad: 'push', drop: 'push', loop: 'none', mix: 'none'};

export function linksOf(saved: Partial<Record<LinkFrom, Link>>): Record<LinkFrom, Link> {
  const from = Object.keys(USUAL) as LinkFrom[];
  return Object.fromEntries(from.map((one) => [one, LINKS[saved[one]!] === undefined ? USUAL[one] : saved[one]])) as Record<LinkFrom, Link>;
}

const PUSH_MS = 350;
const HANDS = {choose: () => undefined, move: () => undefined, fullscreen: () => undefined};

/** Adds a beat to what the visuals hear. They treat it like any other beat, so they stay as calm as they always are. */
export function pushable(hearing: Hearing, now: () => number = () => performance.now()): Hearing & {push(): void} {
  let since = -PUSH_MS;
  return {
    push() {
      // Hitting a pad again and again must not make the wall flicker.
      if (now() - since >= PUSH_MS) since = now();
    },
    hear(smooth, raw) {
      hearing.hear(smooth, raw);
      const left = 1 - (now() - since) / PUSH_MS;
      if (left <= 0) return;
      for (let i = 1; i < 40; i++) {
        smooth[i] = Math.max(smooth[i], 235 * left);
        raw[i] = Math.max(raw[i], 250 * left);
      }
    },
  };
}

/** Lets the visuals answer to the DJ buttons, the way the person chose. */
export function connectReactions(app: App, push: () => void): () => void {
  const {dj} = app;
  if (dj === null) return () => undefined;
  const happened = (from: LinkFrom): void => {
    const link = linksOf(app.settings.get().links)[from];
    if (link === 'push') push();
    if (link === 'next') runCommand(app, {name: 'visualNext'}, HANDS);
  };
  const before = createStore({state: dj.state.get(), pads: dj.pads.lamps.get().pads, grabs: dj.grabs?.lamps.get().pads ?? [], building: false});
  const offs = [
    dj.state.subscribe(() => {
      const [was, is] = [before.get(), dj.state.get()];
      if (is.build === 'on') before.set({building: true});
      if (is.build === 'off' && was.building) {
        before.set({building: false});
        happened('drop');
      }
      if (is.loop === 'on' && was.state.loop !== 'on') happened('loop');
      if (is.mix === 'off' && was.state.mix !== 'off') happened('mix');
      before.set({state: is});
    }),
    dj.pads.lamps.subscribe(() => {
      const {pads} = dj.pads.lamps.get();
      const was = before.get().pads;
      before.set({pads});
      if (pads.some((lamp, i) => lamp === 'on' && was[i] !== 'on')) happened('pad');
    }),
    dj.grabs?.lamps.subscribe(() => {
      const {pads} = dj.grabs!.lamps.get();
      const was = before.get().grabs;
      before.set({grabs: pads});
      if (pads.some((lamp, i) => lamp === 'on' && was[i] !== 'on')) happened('pad');
    }),
  ];
  return () => offs.forEach((off) => off?.());
}
