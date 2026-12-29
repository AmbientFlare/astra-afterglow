import {expect, test} from 'vitest';
import {pick} from '../src/tv/import/match';
import {song as made} from './fakes';

const song = (title: string, album = 'Album') => made(1, {title, artist: 'Ann', album});
const want = (title: string, album = '') => ({title, artist: 'Ann', album});

test('does not blame the album when the playlist names none', () => {
  expect(pick(want('Hurt'), [song('Hurt')]).verdict).toBe('sure');
  expect(pick(want('Hurt', 'Hits'), [song('Hurt')]).why).toMatch(/another album/);
});

test('asks about a named version when there is nothing else to tell by', () => {
  expect(pick(want('Boston'), [song('Boston (Tulsa version)')])).toMatchObject({verdict: 'check', why: expect.stringMatching(/title/)});
});

test('finds a song whose title has more in brackets, and prefers it to a remix', () => {
  const songs = [song('Day n Nite (Crookers remix)'), song('Day n Nite (Nightmare)')];
  expect(pick(want('Day n Nite'), songs)).toMatchObject({verdict: 'check', song: {title: 'Day n Nite (Nightmare)'}});
  expect(pick(want('Happiness (Nightmare)'), [song('Happiness')]).verdict).toBe('check');
});

test('different words in brackets are different songs', () => {
  expect(pick(want('Wall (Morning)'), [song('Wall (Evening Song)')]).verdict).toBe('missing');
});
