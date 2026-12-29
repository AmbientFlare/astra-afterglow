import {expect, test} from 'vitest';
import {createCanPlay} from '../src/sound/formats';
import {createSilentEngine} from '../src/sound/silentEngine';
import type {EngineItem} from '../src/shared';

const item = (key: string, durationMs = 1000): EngineItem => ({key, url: '', codec: 'mp3', container: 'mp3', durationMs, gainDb: 0, join: 'crossfade'});
test('asks the browser about the real format', () => {
  const asked: string[] = [];
  const canPlay = createCanPlay((mime) => { asked.push(mime); return mime.includes('alac') ? '' : 'probably'; });
  expect(canPlay('FLAC', 'flac')).toBe(true);
  expect(canPlay('alac', 'm4a')).toBe(false);
  expect(canPlay('wma', 'asf')).toBe(false);
  expect(asked).toEqual(['audio/flac', 'audio/mp4; codecs="alac"']);
});
test('the silent engine moves through the list like a real one', () => {
  let now = 0;
  const e = createSilentEngine(() => true, () => now);
  e.load([item('a'), item('b'), item('c')], 0, 500, true);
  now = 400; expect(e.status()).toMatchObject({state: 'playing', key: 'a', positionMs: 900, durationMs: 1000});
  now = 600; expect(e.status()).toMatchObject({key: 'b', positionMs: 100});
  e.pause(); now = 9000; expect(e.status()).toMatchObject({state: 'paused', key: 'b', positionMs: 100});
  e.play(); e.jump('c'); e.seek(700); expect(e.status()).toMatchObject({state: 'playing', key: 'c', positionMs: 700});
  e.update([item('c'), item('d')]); expect(e.status()).toMatchObject({key: 'c', positionMs: 700});
  now += 5000; expect(e.status()).toMatchObject({state: 'ended', key: 'd'});
  expect(e.levels()).toHaveLength(16);
});
test('the silent engine repeats', () => {
  let now = 0;
  const e = createSilentEngine(() => true, () => now);
  e.setOptions({crossfadeMs: 0, repeat: 'all'});
  e.load([item('a'), item('b')], 0, 0, true);
  now = 2500; expect(e.status()).toMatchObject({state: 'playing', key: 'a', positionMs: 500});
});
