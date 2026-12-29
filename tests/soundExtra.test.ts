import {expect, test} from 'vitest';
import {createCanPlay} from '../src/sound/formats';
import {createSilentEngine} from '../src/sound/silentEngine';
import type {EngineItem} from '../src/shared';

const item = (key: string, durationMs = 1000): EngineItem =>
  ({key, url: '', codec: 'mp3', container: 'mp3', durationMs, gainDb: 0, join: 'crossfade'});

test('pcm only says yes inside a wav container', () => {
  const asked: string[] = [];
  const canPlay = createCanPlay((mime) => { asked.push(mime); return 'probably'; });
  expect(canPlay('pcm', 'wav')).toBe(true);
  expect(canPlay('pcm', 'aiff')).toBe(false);
  expect(canPlay('pcm', 'mp3')).toBe(false);
  expect(asked).toEqual(['audio/wav']);
});

test('webm containers ask about webm, not ogg', () => {
  const asked: string[] = [];
  const canPlay = createCanPlay((mime) => { asked.push(mime); return 'probably'; });
  expect(canPlay('opus', 'webm')).toBe(true);
  expect(canPlay('vorbis', 'webm')).toBe(true);
  expect(canPlay('opus', 'ogg')).toBe(true);
  expect(asked).toEqual([
    'audio/webm; codecs="opus"',
    'audio/webm; codecs="vorbis"',
    'audio/ogg; codecs="opus"',
  ]);
});

test('play() while playing keeps the position instead of jumping back', () => {
  let now = 0;
  const e = createSilentEngine(() => true, () => now);
  e.load([item('a'), item('b')], 0, 0, true);
  now = 300;
  e.play();
  expect(e.status().positionMs).toBe(300);
  now = 800;
  e.play();
  expect(e.status().positionMs).toBe(800);
  e.pause();
  now = 5000;
  e.play();
  expect(e.status().positionMs).toBe(800);
});