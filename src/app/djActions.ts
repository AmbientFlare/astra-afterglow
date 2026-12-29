import {isTaken} from '../commands/keyboard';
import type {AppSettings} from '../contracts';
import type {App} from './app';
import type {Desk} from './desk';
import {runCommand, type Hands} from './run';

const NO_HANDS: Hands = {choose: () => undefined, move: () => undefined, fullscreen: () => undefined};

/** One thing a key can do on the DJ page and over the player. Other hardware can use the same list. */
export interface DjAction {
  id: string;
  name: string;
  /** '' where another key does it already. */
  key: string;
  run(app: App): void;
}

const PAD_KEYS = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i'];

export async function hitPad(app: App, index: number): Promise<void> {
  if ((await app.dj?.pads.hit(index)) === false) app.notify('This sound cannot be played. Pick another one for the pad.');
}
/** Puts what was just heard on a pad: the first empty one, unless told which. */
export async function grab(app: App, side: number | null, slot?: number): Promise<void> {
  const {dj} = app;
  if (!dj?.grabs) return;
  const got = await dj.grabs.grab(side, app.settings.get().grabBeats, slot);
  if (got === 'nothing') return app.notify('Nothing to grab yet. Play a song and give it a moment. Songs longer than 10 minutes cannot be grabbed.');
  if (got === 'short') return app.notify('The song has only just started. Let it play a few beats first.');
  if (got === 'full') return app.notify('All 8 grab pads are full. Delete one under "Change the grabs" first.');
  if (got === 'failed') return app.notify('This piece could not be grabbed. Try again in a moment.');
  if (side !== null) dj.desk?.look.set({[side === 0 ? 'left' : 'right']: 'grabs'});
  if (!got.saved) return app.notify('This grab works now, but could not be saved for next time.');
  app.notify(`${got.less ? 'The song was not far enough, so only' : 'Grabbed'} ${Number(got.beats.toFixed(2))} ${got.beats === 1 ? 'beat' : 'beats'}${got.less ? ' went' : ''} on grab pad ${got.slot + 1}.`);
}
/** Drops a grab into the music. An empty pad takes one instead. */
export async function hitGrab(app: App, slot: number, side: number | null = null): Promise<void> {
  const box = app.dj?.grabs;
  if (!box) return;
  if (box.list.get().grabs[slot] === null) return grab(app, side, slot);
  if (!(await box.hit(slot))) app.notify('This grab cannot be played. Delete it and grab it again.');
}
export function mixNow(app: App): void {
  if (app.dj?.mixNow() === false) app.notify('There is no next song to mix yet. Play something and add a song to the queue.');
}
/** The free decks make their own loops. False when they are not in use. */
function freeLoop(app: App, beats: number): boolean {
  const decks = app.dj?.desk?.free();
  if (!decks) return false;
  if (!decks.loop(decks.current(), beats)) app.notify('This part has no steady beat to repeat.');
  return true;
}
export async function loop(app: App): Promise<void> {
  if (freeLoop(app, app.settings.get().loopBeats)) return;
  if ((await app.dj?.loop(app.settings.get().loopBeats)) === false) {
    app.notify('This part cannot be repeated on the beat. Try again in a moment, or with another song.');
  }
}
/** Starts a loop of this many beats, changes the running one to it, or ends it when it has that size already. */
export async function sizeLoop(app: App, beats: number, slip = false): Promise<void> {
  const {dj} = app;
  if (dj === null || freeLoop(app, beats)) return;
  const now = dj.looping.get().beats;
  const good = now === null || now === beats ? await dj.loop(beats, slip) : await dj.resize(beats);
  if (!good && now !== beats) app.notify('This part cannot be repeated on the beat. Try again in a moment, or with another song.');
}
/** The shortest loop, as an effect. By itself the song runs on underneath; from a loop it only makes that shorter. */
export const STUTTER_BEATS = 0.25;
export const stutter = (app: App): Promise<void> => sizeLoop(app, STUTTER_BEATS, true);
const CUE_COLORS = ['#ff7a7a', '#ffb057', '#ffe066', '#8ce99a', '#6fd6ff', '#9aa8ff', '#d99bff', '#ff9bd2'];
/** Jumps to a mark, or sets it here when it is still empty. */
export function cueAt(app: App, desk: Desk, side: number, index: number): void {
  const {key, url, positionMs} = desk.decks()[side];
  if (key === '') return;
  const {cues} = desk.marks.get(url);
  const cue = cues[index];
  // On a real deck a mark also starts a song that stands still.
  const free = desk.free();
  if (cue) return free ? free.jump(side, cue.ms) : desk.jumpTo(side, cue.ms);
  const made = {ms: Math.round(positionMs), name: `Mark ${index + 1}`, color: CUE_COLORS[index]};
  desk.marks.set(url, {cues: cues.map((old, i) => (i === index ? made : old))}).catch(() => app.notify('This mark could not be saved.'));
}
function cueKey(app: App, index: number): void {
  const desk = app.dj?.desk;
  if (desk === undefined) return;
  const side = desk.decks().findIndex((one) => one.current);
  if (side >= 0) cueAt(app, desk, side, index);
}
export function switchLevel(app: App): void {
  app.settings.set({djLevel: app.settings.get().djLevel === 'simple' ? 'advanced' : 'simple'});
}
const FEELS: Array<AppSettings['feel']> = ['calm', 'normal', 'wild'];
export function nextFeel(app: App): void {
  app.settings.set({feel: FEELS[(FEELS.indexOf(app.settings.get().feel) + 1) % FEELS.length]});
}
export const nextVisual = (app: App): void => runCommand(app, {name: 'visualNext'}, NO_HANDS);
export function resetSound(app: App): void {
  app.dj?.reset();
  app.dj?.pads.stop();
  app.dj?.grabs?.stop();
}

export const DJ_ACTIONS: DjAction[] = [
  {id: 'mix', name: 'Mix now', key: 'x', run: mixNow},
  {id: 'bass', name: 'Bass cut', key: 'z', run: (app) => app.dj?.press('bass')},
  {id: 'echo', name: 'Echo', key: 'c', run: (app) => app.dj?.press('echo')},
  {id: 'sweep', name: 'Sweep', key: 'v', run: (app) => app.dj?.press('sweep')},
  {id: 'build', name: 'Build up and drop', key: 'n', run: (app) => app.dj?.press('build')},
  {id: 'space', name: 'Big room', key: 'a', run: (app) => app.dj?.press('space')},
  {id: 'flanger', name: 'Jet', key: 's', run: (app) => app.dj?.press('flanger')},
  {id: 'phaser', name: 'Swirl', key: 'd', run: (app) => app.dj?.press('phaser')},
  {id: 'loop', name: 'Loop', key: 'l', run: (app) => void loop(app)},
  {id: 'stutter', name: 'Stutter', key: 'o', run: (app) => void stutter(app)},
  {id: 'reset', name: 'Reset sound', key: 'k', run: resetSound},
  ...PAD_KEYS.map((key, i): DjAction => ({id: `pad${i + 1}`, name: `Pad ${i + 1}`, key, run: (app) => void hitPad(app, i)})),
  {id: 'grab', name: 'Grab the last beats', key: 'p', run: (app) => void grab(app, null)},
  ...PAD_KEYS.map((_, i): DjAction => ({id: `grab${i + 1}`, name: `Grab pad ${i + 1}`, key: '', run: (app) => void hitGrab(app, i)})),
  {id: 'toggle', name: 'Play or pause', key: '', run: (app) => app.player.toggle()},
  ...CUE_COLORS.map((_, i): DjAction => ({id: `cue${i + 1}`, name: `Mark ${i + 1} in the song`, key: '', run: (app) => cueKey(app, i)})),
  {id: 'level', name: 'Simple or Advanced DJ', key: 'g', run: switchLevel},
  {id: 'visual', name: 'Next visual', key: 'j', run: nextVisual},
  {id: 'feel', name: 'Visual energy', key: 'h', run: nextFeel},
  {id: 'blackout', name: 'Blackout', key: '', run: (app) => runCommand(app, {name: 'blackout'}, NO_HANDS)},
];

/** The key of each action: the person's own, or the one it came with. */
export function keysOf(app: App): Record<string, string> {
  const {keys} = app.settings.get();
  return Object.fromEntries(DJ_ACTIONS.map(({id, key}) => [id, typeof keys[id] === 'string' ? keys[id] : key]));
}

export function actionFor(app: App, key: string): DjAction | undefined {
  const keys = keysOf(app);
  return key === '' ? undefined : DJ_ACTIONS.find(({id}) => keys[id] === key);
}

/** Gives an action a key. Another action that had it goes without. False when the key is needed elsewhere. */
export function setKey(app: App, id: string, key: string): boolean {
  if (key !== '' && (isTaken(key) || key.length !== 1)) return false;
  const keys = keysOf(app);
  for (const other of Object.keys(keys)) if (key !== '' && keys[other] === key) keys[other] = '';
  app.settings.set({keys: {...keys, [id]: key}});
  return true;
}
