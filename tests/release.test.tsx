import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {IDBFactory} from 'fake-indexeddb';
import {afterEach, expect, test, vi} from 'vitest';
import {takeTurn} from '../src/app/onePlayer';
import {openShow} from '../src/app/openShow';
import {answerRemote} from '../src/app/remote';
import {startSaving, stopSaving, savingOf} from '../src/app/saving';
import {ANSWER_MS, Popup} from '../src/screens/Popup';
import {originsFor} from '../src/servers/access';
import {createAwake} from '../src/sound/awake';
import {askForSpeakers, keepSpeakers, type Devices} from '../src/sound/speakers';
import {openBlobs} from '../src/store/blobs';
import {createEventSaver, STALL_MS} from '../src/store/eventSaver';
import {createSettings, DEFAULTS, SETTINGS_KEY} from '../src/store/settings';
import {fakeApp} from './fakeApp';
import {fakeKv, fakeServer, song, songs} from './fakes';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

test('the screen stays on: asked for again after the window was covered or refused', async () => {
  const doc = Object.assign(new EventTarget(), {visibilityState: 'visible'});
  const locks: Array<EventTarget & {release(): Promise<void>}> = [];
  let refuse = true;
  const request = vi.fn(async () => {
    if (refuse) throw new Error('no');
    const lock = Object.assign(new EventTarget(), {release: vi.fn(async () => undefined)});
    locks.push(lock);
    return lock;
  });
  const awake = createAwake(doc as unknown as Document, {wakeLock: {request}} as unknown as Navigator);
  awake(true);
  await settle();
  refuse = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(locks).toHaveLength(1);
  locks[0].dispatchEvent(new Event('release'));
  doc.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(locks).toHaveLength(2);
  awake(false);
  expect(locks[1].release).toHaveBeenCalled();
});

const speaker = (deviceId: string, label = deviceId) => ({kind: 'audiooutput', deviceId, label});
function fakeDevices(list: Array<{kind: string; deviceId: string; label: string}>) {
  const stop = vi.fn();
  const target = new EventTarget();
  const devices = Object.assign(target, {
    list,
    enumerateDevices: async () => devices.list,
    getUserMedia: async () => ({getTracks: () => [{stop}]}),
  });
  return {devices, stop, plug: () => target.dispatchEvent(new Event('devicechange'))};
}

test('names the speakers and lets go of the microphone at once', async () => {
  const {devices, stop} = fakeDevices([speaker('default'), speaker('pa', 'The PA'), {kind: 'audioinput', deviceId: 'mic', label: 'Mic'}]);
  expect(await askForSpeakers(devices as unknown as Devices)).toEqual([{id: 'pa', name: 'The PA'}]);
  expect(stop).toHaveBeenCalled();
});

test('unplugged speakers fall back to the normal ones, and are used again when they return', async () => {
  const {devices, plug} = fakeDevices([speaker('default'), speaker('pa')]);
  const used: string[] = [];
  const notify = vi.fn();
  keepSpeakers({devices: devices as unknown as Devices, chosen: () => 'pa', onChosen: () => undefined, use: async (id) => void used.push(id), notify});
  await settle();
  devices.list = [speaker('default')];
  plug();
  await settle();
  devices.list = [speaker('default'), speaker('pa')];
  plug();
  await settle();
  expect(used).toEqual(['pa', '', 'pa']);
  expect(notify).toHaveBeenCalledTimes(1);
});

test('a second player waits, and starts when the first one closes', async () => {
  let release: (() => void) | undefined;
  const locks = {
    request: async (_name: string, a: unknown, b?: (lock: unknown) => unknown) => {
      if (typeof a !== 'function') return b?.(null);
      await new Promise<void>((done) => { release = done; });
      return a({});
    },
  } as unknown as LockManager;
  const onWait = vi.fn();
  let started = false;
  void takeTurn(locks, onWait).then(() => { started = true; });
  await settle();
  expect([onWait.mock.calls.length, started]).toEqual([1, false]);
  release?.();
  await settle();
  expect(started).toBe(true);
});

test('the show window opens on the second screen', async () => {
  const here = {availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1080};
  const wall = {availLeft: 1920, availTop: 0, availWidth: 1280, availHeight: 720};
  const open = vi.fn((..._: unknown[]) => ({}));
  const win = {screen: {isExtended: true}, open, getScreenDetails: async () => ({screens: [here, wall], currentScreen: here})};
  await openShow(win as unknown as Window, () => undefined);
  expect(open.mock.calls[0][2]).toBe('popup,left=1920,top=0,width=1280,height=720');
  const notify = vi.fn();
  await openShow({screen: {}, open: () => null} as unknown as Window, notify);
  expect(notify).toHaveBeenCalledOnce();
});

function pair() {
  const make = () => ({onmessage: null as ((e: MessageEvent) => void) | null, close: () => undefined, postMessage: (_: unknown): void => undefined});
  const [a, b] = [make(), make()];
  a.postMessage = (data) => b.onmessage?.({data} as MessageEvent);
  b.postMessage = (data) => a.onmessage?.({data} as MessageEvent);
  return [a, b] as const;
}

const blank = async () => new Blob(['x']);

test('the toolbar window is a small player', async () => {
  const app = await fakeApp();
  app.player.play(songs, {context: {type: 'songs'} as never});
  const [far, near] = pair();
  const showMe = vi.fn();
  answerRemote(app, far, showMe);
  const {container} = render(<Popup channel={near} open={() => undefined} close={() => undefined} find={blank} />);
  expect(screen.getByText('Song 1')).toBeTruthy();
  expect(screen.getByText('The Testers')).toBeTruthy();
  expect(container.querySelector('img')?.src).toContain('/art/art1/');
  fireEvent.click(screen.getByRole('button', {name: 'Next'}));
  await vi.waitFor(() => expect(screen.getByText('Song 2')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', {name: 'Previous'}));
  await vi.waitFor(() => expect(screen.getByText('Song 1')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', {name: 'Pause'}));
  await vi.waitFor(() => expect(screen.getByRole('button', {name: 'Play'})).toBeTruthy());
  fireEvent.change(screen.getByLabelText('Volume'), {target: {value: '0.4'}});
  expect(app.settings.get().volume).toBe(0.4);
  fireEvent.change(screen.getByLabelText('Position in the song'), {target: {value: '90000'}});
  await vi.waitFor(() => expect(app.player.position().positionMs).toBeGreaterThanOrEqual(90000));
  fireEvent.click(screen.getByRole('button', {name: 'Show Astra Afterglow'}));
  expect(showMe).toHaveBeenCalled();
  app.player.stop();
});

test('the toolbar window follows the song while it is open', async () => {
  const app = await fakeApp();
  app.player.play(songs, {context: {type: 'songs'} as never});
  const [far, near] = pair();
  answerRemote(app, far, () => undefined);
  render(<Popup channel={near} open={() => undefined} close={() => undefined} find={blank} />);
  await vi.waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Position in the song').value).not.toBe('0'), 3000);
  app.player.stop();
});

test('the toolbar window opens a player when there is none', async () => {
  vi.useFakeTimers();
  const open = vi.fn();
  render(<Popup channel={pair()[0]} open={open} close={() => undefined} find={blank} />);
  act(() => void vi.advanceTimersByTime(ANSWER_MS + 10));
  fireEvent.click(screen.getByRole('button', {name: 'Open Astra Afterglow'}));
  expect(open).toHaveBeenCalled();
});

test('a server that goes silent does not hold up a save', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const blobs = await openBlobs();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const silent = ((_: string, init: RequestInit) =>
    new Promise((_done, fail) => init.signal?.addEventListener('abort', () => fail(new Error('aborted'))))) as unknown as typeof fetch;
  const work = createEventSaver(blobs, () => true, silent).save(fakeServer(), {id: 'p', name: 'P', editable: true}, [song(1)], () => undefined);
  for (let i = 0; i < 8; i++) {
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await new Promise((done) => setImmediate(done));
  }
  expect((await work).failed).toEqual([{title: 'Song 1', reason: 'The server stopped answering.'}]);
});

test('a save can be stopped', async () => {
  const app = await fakeApp({server: fakeServer({playlist: async () => ({playlist: {id: 'p', name: 'P', editable: true}, songs}) as never})});
  vi.stubGlobal('fetch', (_: string, init: RequestInit) =>
    new Promise((_done, fail) => init.signal?.addEventListener('abort', () => fail(new Error('aborted')))));
  const work = startSaving(app, {id: 'p', name: 'P', editable: true});
  await new Promise((done) => setTimeout(done, 30));
  stopSaving(app);
  await work;
  expect(savingOf(app).get()).toMatchObject({running: false, error: ''});
  expect(savingOf(app).get().result?.failed).toHaveLength(3);
});

test('damaged saved settings go back to normal one by one', () => {
  const saved = {light: 'purple', looks: 'x', folders: [null], volume: 7, crossfadeSec: '9', homeLook: 'big', rotation: 3};
  const s = createSettings(fakeKv({[SETTINGS_KEY]: JSON.stringify(saved)})).get();
  expect(s).toEqual({...DEFAULTS, homeLook: 'big', volume: 1});
});

test('a change still counts when the browser cannot keep it', () => {
  const kv = {...fakeKv(), setItem: () => { throw new Error('full'); }};
  const settings = createSettings(kv);
  settings.set({volume: 0.5});
  expect(settings.get().volume).toBe(0.5);
});

test('signing out gives the server address back to the browser', async () => {
  const app = await fakeApp();
  const giveBack = vi.fn(async (address: string) => void originsFor(address));
  app.access.giveBack = giveBack;
  await app.signOut();
  expect(giveBack).toHaveBeenCalledOnce();
});
