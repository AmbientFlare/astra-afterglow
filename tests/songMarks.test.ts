// @vitest-environment node
import 'fake-indexeddb/auto';
import {expect, test} from 'vitest';
import type {SongShape} from '../src/sound/shape';
import {openBlobs} from '../src/store/blobs';
import {corrected, createSongMarks, NO_MARKS} from '../src/store/songMarks';

const shape: SongShape = {startMs: 0, endMs: 200_000, gaps: [], first: {atMs: 100, everyMs: 500}, last: null};
const cue = {ms: 5000, name: 'Drop', color: '#ffffff'};

test('marks are there again after a restart, and nothing of the login is kept', async () => {
  const blobs = await openBlobs('marks-test');
  const first = createSongMarks(blobs);
  await first.set('http://music.test/stream?id=1&t=secret', {cues: [cue, ...NO_MARKS.cues.slice(1)], bpm: 128});
  const again = createSongMarks(blobs);
  const url = 'http://music.test/stream?id=1&t=other';
  expect(again.get(url)).toEqual(NO_MARKS);
  await again.set(url, {shiftMs: 20});
  expect(again.get(url)).toMatchObject({bpm: 128, shiftMs: 20});
  expect(again.get(url).cues).toHaveLength(8);
  expect(again.get(url).cues[0]).toEqual(cue);
  expect(JSON.stringify(await blobs.keys('marks'))).not.toContain('secret');
  expect(again.get('http://music.test/stream?id=2').cues[0]).toBeNull();
});

test('a correction moves and paces the beats, and gives a song without beats some', () => {
  expect(corrected(shape, NO_MARKS)).toBe(shape);
  expect(corrected(shape, {...NO_MARKS, shiftMs: 30}).first).toEqual({atMs: 130, everyMs: 500});
  const paced = corrected({...shape, first: null}, {...NO_MARKS, bpm: 100});
  expect(paced.first).toEqual({atMs: 0, everyMs: 600});
  expect(paced.last?.everyMs).toBe(600);
});
