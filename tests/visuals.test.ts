import {expect, test} from 'vitest';
import {picturesFor} from '../src/app/pictures';
import {VISUALS} from '../src/contracts';
import {BINS} from '../src/sound/output';
import {Calm} from '../src/visuals/calm';
import {Ear} from '../src/visuals/ear';
import {gifFrames} from '../src/visuals/frames';
import {LOOKS} from '../src/visuals/looks';
import {EFFECTS} from '../src/visuals/shaders';
import {fakeApp} from './fakeApp';

test('every visual has its drawing, and Clip Mix its eight effects', () => {
  expect(LOOKS).toHaveLength(VISUALS.length);
  expect(EFFECTS).toHaveLength(8);
});

test('hears a kick drum as beats, and silence as none', () => {
  const ear = new Ear();
  let beats = 0;
  const quiet = new Uint8Array(BINS);
  const kick = new Uint8Array(BINS).fill(220, 0, 12);
  for (let i = 0; i < 600; i++) if (ear.listen(1 / 60, i % 30 < 5 ? kick : quiet, i % 30 < 5 ? kick : quiet, true)) beats++;
  expect(beats).toBeGreaterThan(15);
  expect(beats).toBeLessThan(21);
  for (let i = 0; i < 200; i++) expect(new Ear().listen(1 / 60, quiet, quiet, true)).toBe(false);
});

test('the wall cannot flash: black and white in turn stays nearly dark', () => {
  const calm = new Calm();
  let brightest = 0;
  for (let i = 0; i < 300; i++) {
    const picture = i % 10 < 5 ? 1 : 0;
    brightest = Math.max(brightest, picture * calm.keep(picture, 1 / 60));
  }
  expect(brightest).toBeLessThan(0.1);
  for (let i = 0; i < 200; i++) calm.keep(0.8, 1 / 60);
  expect(calm.keep(0.8, 1 / 60)).toBe(1);
});

test('splits a moving GIF into its pictures', () => {
  const frame = [33, 249, 4, 0, 5, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0];
  const file = new Uint8Array([71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, ...frame, ...frame, 59]);
  const moving = gifFrames(file);
  expect(moving?.frames.map((one) => one.ms)).toEqual([50, 50]);
  expect(gifFrames(new Uint8Array(20))).toBe(null);
});

test('own pictures come first, then the artist, then the cover', async () => {
  const app = await fakeApp();
  app.pictures.set({cover: 'cover', fan: ['fan1', 'fan2']});
  app.settings.set({pictures: 'album'});
  expect(picturesFor(app).pictures).toEqual(['cover']);
  app.settings.set({pictures: 'artist'});
  expect(picturesFor(app).pictures).toEqual(['fan1', 'fan2']);
  app.pictures.set({own: [{id: 'x', name: 'a.png', kind: 'image', blob: new Blob(), addedAt: 1}]});
  expect(picturesFor(app).pictures).toEqual(['file:x']);
});
