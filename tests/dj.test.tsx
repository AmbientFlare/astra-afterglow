import {act, fireEvent, screen, waitFor, within} from '@testing-library/react';
import {expect, test, vi} from 'vitest';
import {showState} from '../src/app/control';
import {makeFolder, ofFile, ofFolder, removeFile, removeFolder, togglePictures} from '../src/app/folders';
import {connectPictures, picturesFor, reloadOwn} from '../src/app/pictures';
import {rotationOf, stepInRotation} from '../src/app/rotation';
import {runCommand} from '../src/app/run';
import {fakeApp} from './fakeApp';
import {songs} from './fakes';
import {app, click, show} from './screen';

const hands = {choose() {}, move() {}, fullscreen() {}};
const context = {context: {type: 'songs' as const, name: 'x'}};
const png = (name: string): File => new File(['x'], name, {type: 'image/png'});

test('rotation: steps skip what is out, from anywhere, and it is never empty', () => {
  expect(stepInRotation(['melt', 'liquid'], 'melt', 1)).toBe('liquid');
  expect(stepInRotation(['melt', 'liquid'], 'liquid', 1)).toBe('melt');
  expect(stepInRotation(['melt', 'liquid'], 'vinyl', -1)).toBe('liquid');
  expect(stepInRotation(['melt'], 'melt', 1)).toBe('melt');
  expect(rotationOf({rotation: []})).toHaveLength(9);
});

test('rotation: the keys and every new song stay in it, a number key shows any', async () => {
  const a = await fakeApp();
  a.settings.set({rotation: ['melt', 'liquid'], visual: 'melt', changeVisual: 'song'});
  runCommand(a, {name: 'visualNext'}, hands);
  expect(a.settings.get().visual).toBe('liquid');
  runCommand(a, {name: 'pickVisual', index: 9}, hands);
  expect(a.settings.get().visual).toBe('vinyl');
  a.player.play(songs, context);
  const end = connectPictures(a);
  a.player.next();
  await waitFor(() => expect(a.settings.get().visual).toBe('melt'));
  end();
  a.player.stop();
});

test('page: ticking visuals off, and the last one cannot go', async () => {
  const a = await fakeApp();
  a.settings.set({rotation: ['melt', 'vinyl']});
  show(a); click('Psychedelic DJ'); click('Visuals');
  fireEvent.click(screen.getByRole('checkbox', {name: 'Vinyl'}));
  expect(app.settings.get().rotation).toEqual(['melt']);
  expect(screen.getByRole<HTMLInputElement>('checkbox', {name: 'Melt'}).disabled).toBe(true);
  click('Show Vinyl');
  expect(app.settings.get().visual).toBe('vinyl');
});

test('sliders: each visual keeps its own, and a look can be saved by name', async () => {
  const a = await fakeApp();
  show(a); click('Psychedelic DJ'); click('Visuals');
  click('Show Fractal');
  expect(screen.queryByLabelText(/Liquid.*Dripping/)).toBe(null);
  fireEvent.change(screen.getByLabelText(/^Speed/), {target: {value: '0.9'}});
  click('Show Melt');
  expect(showState(app).knobs).toEqual([0.5, 0.5, 0.5, 0.5]);
  click('Show Fractal');
  expect(showState(app).knobs[3]).toBe(0.9);
  fireEvent.change(screen.getByLabelText('Name for this look'), {target: {value: 'Dark room'}});
  click('Save this look');
  fireEvent.change(screen.getByLabelText(/^Speed/), {target: {value: '0.1'}});
  expect(app.settings.get().looks[0]).toMatchObject({name: 'Dark room', base: 'fractal', knobs: [0.5, 0.5, 0.5, 0.1]});
  expect(app.settings.get().tweaks.fractal![3]).toBe(0.9);
});

test('folders: a song uses what was picked for it, others the folder in use', async () => {
  const a = await fakeApp();
  const club = makeFolder(a, 'Club');
  const {added: [one]} = await a.files.add([png('one.png')], club);
  const {added: [two]} = await a.files.add([png('two.png')]);
  await reloadOwn(a);
  a.pictures.set({cover: 'cover'});
  a.player.play(songs, context);
  expect(picturesFor(a).pictures).toHaveLength(2);
  a.settings.set({picturesFrom: ofFolder(club)});
  expect(picturesFor(a).pictures).toEqual([ofFile(one.id)]);
  togglePictures(a, songs[0], ofFile(two.id));
  expect(picturesFor(a).pictures).toEqual([ofFile(two.id)]);
  await removeFile(a, two.id);
  expect(a.settings.get().songPictures).toEqual([]);
  expect(picturesFor(a).pictures).toEqual([ofFile(one.id)]);
  a.settings.set({picturesFrom: 'covers'});
  expect(picturesFor(a).pictures).toEqual(['cover']);
  a.settings.set({picturesFrom: ofFolder(club)});
  await removeFolder(a, club);
  expect(a.settings.get()).toMatchObject({folders: [], picturesFrom: 'all'});
  expect(picturesFor(a).pictures).toEqual([ofFile(one.id)]);
  a.player.stop();
});

test('page: make a folder, add into it, and give it to a song', async () => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  const a = await fakeApp();
  show(a); click('Psychedelic DJ'); click('Pictures');
  fireEvent.change(screen.getByLabelText('New folder name'), {target: {value: 'Club'}});
  click('Make folder');
  fireEvent.change(screen.getByLabelText('Pictures or clips to add'), {target: {files: [png('one.png')]}});
  const where = await screen.findByLabelText<HTMLSelectElement>('Folder for one.png');
  expect(where.selectedOptions[0].textContent).toBe('Club');
  act(() => app.view.set({menu: 'song', menuSong: songs[1]}));
  fireEvent.click(screen.getByRole('menuitem', {name: 'Choose its pictures'}));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name: 'Club'}));
  expect(app.settings.get().songPictures).toMatchObject([{key: 'srv1/' + songs[1].id, title: 'Song 2'}]);
  click('Remove the pictures for Song 2');
  expect(app.settings.get().songPictures).toEqual([]);
});

test('a song can have several pictures and folders, and losing one keeps the rest', async () => {
  const a = await fakeApp();
  const club = makeFolder(a, 'Club');
  const {added: [one]} = await a.files.add([png('one.png')], club);
  const {added: [two, three]} = await a.files.add([png('two.png'), png('three.png')]);
  await reloadOwn(a);
  a.player.play(songs, context);
  for (const show of [ofFile(three.id), ofFolder(club), ofFile(one.id)]) togglePictures(a, songs[0], show);
  // The first is also in the folder: it comes up once.
  expect(picturesFor(a).pictures).toEqual([ofFile(three.id), ofFile(one.id)]);
  togglePictures(a, songs[0], ofFile(one.id));
  await removeFile(a, three.id);
  expect(a.settings.get().songPictures).toMatchObject([{show: [ofFolder(club)]}]);
  togglePictures(a, songs[0], ofFolder(club));
  expect(a.settings.get().songPictures).toEqual([]);
  a.player.stop();
});

test('a single picture chosen before there could be several still counts', async () => {
  const a = await fakeApp();
  const {added: [one, two]} = await a.files.add([png('one.png'), png('two.png')]);
  await reloadOwn(a);
  a.player.play(songs, context);
  a.settings.set({songPictures: [{key: 'srv1/' + songs[0].id, title: 'x', artist: 'y', show: ofFile(one.id)}]});
  expect(picturesFor(a).pictures).toEqual([ofFile(one.id)]);
  togglePictures(a, songs[0], ofFile(two.id));
  expect(picturesFor(a).pictures).toEqual([ofFile(one.id), ofFile(two.id)]);
  a.player.stop();
});

test('page: the picker stays open while several are picked', async () => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  const a = await fakeApp();
  await a.files.add([png('one.png'), png('two.png')]);
  await reloadOwn(a);
  show(a);
  act(() => app.view.set({menu: 'songPictures', menuSong: songs[1]}));
  const pick = (name: string): HTMLElement => within(screen.getByRole('dialog')).getByRole('button', {name});
  fireEvent.click(pick('one.png'));
  fireEvent.click(pick('two.png'));
  expect(pick('one.png').getAttribute('aria-pressed')).toBe('true');
  expect(pick('two.png').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(pick('one.png'));
  expect(pick('one.png').getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(pick('The same as other songs'));
  expect(app.settings.get().songPictures).toEqual([]);
  fireEvent.click(pick('Done'));
  expect(screen.queryByRole('dialog')).toBe(null);
});
