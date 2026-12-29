import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import {isMusic, isOtherMusic, readTags} from '../src/local/tags';

const open = (name: string): Blob => new Blob([readFileSync(`tests/music/${name}`)]);

it.each([
  ['v3.mp3', 'mp3'], ['v4.mp3', 'mp3'], ['plain.mp3', 'mp3'], ['aac.m4a', 'aac'], ['alac.m4a', 'alac'],
  ['song.flac', 'flac'], ['song.opus', 'opus'], ['song.ogg', 'vorbis'],
])('reads %s', async (name, codec) => {
  const tags = await readTags(name, open(name));
  expect(tags).toMatchObject({
    title: 'Blå Song', artist: 'The Testers', album: 'First Album', albumArtist: 'Testers & Co',
    genres: ['House', 'Techno'], year: 2019, track: 3, disc: 2, codec, channels: 1,
  });
  expect(Math.abs((tags.durationMs ?? 0) - 3000)).toBeLessThan(120);
});

it.each(['v3.mp3', 'aac.m4a', 'song.flac'])('finds the picture in %s', async (name) => {
  const bytes = new Uint8Array(await (await readTags(name, open(name))).picture!.arrayBuffer());
  expect([...bytes.slice(0, 2), ...bytes.slice(-2)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
});

it('reads wav and bare aac', async () => {
  const wav = await readTags('song.wav', open('song.wav'));
  expect(wav).toMatchObject({title: 'Blå Song', artist: 'The Testers', codec: 'wav'});
  expect(wav.durationMs).toBe(3000);
  const aac = await readTags('song.aac', open('song.aac'));
  expect(Math.abs((aac.durationMs ?? 0) - 3000)).toBeLessThan(300);
});

it('gives what it can for a damaged, cut or empty file', async () => {
  for (const name of ['v3.mp3', 'aac.m4a', 'song.flac', 'song.opus', 'song.wav']) {
    const whole = open(name);
    for (const size of [0, 3, 11, 40, 200, 700]) {
      await expect(readTags(name, whole.slice(0, size))).resolves.toHaveProperty('codec');
    }
  }
  const junk = new Blob([Uint8Array.from({length: 5000}, (_, i) => (i * 7919) % 256)]);
  for (const name of ['a.mp3', 'a.m4a', 'a.flac', 'a.ogg', 'a.wav', 'a.aac']) {
    await expect(readTags(name, junk)).resolves.toHaveProperty('codec');
  }
});

it('knows music by its name', () => {
  expect([isMusic('A.MP3'), isMusic('cover.jpg'), isMusic('mp3'), isOtherMusic('b.wma')]).toEqual([true, false, true, true]);
});
