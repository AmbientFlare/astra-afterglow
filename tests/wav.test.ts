import {expect, test} from 'vitest';
import {toWav} from '../src/sound/wav';

test('writes plain 16-bit sound, the channels side by side, never over the edge', () => {
  const wav = toWav([Float32Array.of(0, 1, 2), Float32Array.of(-1, 0.5, 0)], 44_100);
  expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF');
  expect(new DataView(wav).getUint32(24, true)).toBe(44_100);
  expect([...new Int16Array(wav, 44)]).toEqual([0, -32767, 32767, 16384, 32767, 0]);
});
