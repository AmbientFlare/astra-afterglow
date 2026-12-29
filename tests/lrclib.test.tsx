import {act, fireEvent, screen, waitFor} from '@testing-library/react';
import {expect, test, vi} from 'vitest';
import {findLyrics, findWords} from '../src/app/lyrics';
import {createLrclib, readTimed, readWords} from '../src/servers/lrclib';
import {fakeApp} from './fakeApp';
import {fakeServer, song, songs} from './fakes';
import {app, click, show} from './screen';

const answer = (body: unknown, status = 200, headers = {}): Response => new Response(JSON.stringify(body), {status, headers});
const missing = (): Response => answer({name: 'TrackNotFound'}, 404);
const timed = '[00:01.50]One\n[00:03.00]\n[00:02.00][00:04.00]Two';

test('timed lyrics are read, in order, with repeats and pauses', () => {
  expect(readTimed(`[ar:x]\n${timed}\n[01:02]<01:02.10>Three <01:03.00>four`)).toEqual([
    {atMs: 1500, text: 'One'}, {atMs: 2000, text: 'Two'}, {atMs: 3000, text: '♪'}, {atMs: 4000, text: 'Two'},
    {atMs: 62000, text: 'Three four'},
  ]);
});

test('asks with only the song, artist, album and length, and once per song', async () => {
  const get = vi.fn(async (_url: string, _init?: RequestInit) => answer({duration: 180, syncedLyrics: timed, plainLyrics: 'x'}));
  const look = createLrclib({get: get as never});
  expect((await look(song(1)))[0]).toEqual({atMs: 1500, text: 'One'});
  await look(song(1));
  // Once for the song, and once for a version of it with timed words.
  expect(get.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/api/get', '/api/search']);
  const url = new URL(get.mock.calls[0][0]);
  expect(url.origin + url.pathname).toBe('https://lrclib.net/api/get');
  expect([...url.searchParams.keys()].sort()).toEqual(['album_name', 'artist_name', 'duration', 'track_name']);
  expect(get.mock.calls[0][1]).toMatchObject({credentials: 'omit', referrerPolicy: 'no-referrer'});
});

test('without an exact match it takes a timed one of about the same length', async () => {
  const s = song(1);
  const sec = s.durationMs / 1000;
  const get = vi.fn(async (url: string) => url.includes('/api/get') ? missing() : answer([
    {duration: sec + 60, syncedLyrics: '[00:01.00]Wrong'},
    {duration: sec, plainLyrics: 'Plain'},
    {duration: sec + 2, syncedLyrics: '[00:01.00]Right'},
  ]));
  expect(await createLrclib({get: get as never})(s)).toEqual([{atMs: 1000, text: 'Right'}]);
});

test('waits when it is told to, and asks nothing about a song without a name', async () => {
  let now = 0;
  const get = vi.fn(async () => answer({}, 429, {'Retry-After': '30'}));
  const look = createLrclib({get: get as never, now: () => now});
  expect(await look(song(1))).toEqual([]);
  expect(await look(song(2))).toEqual([]);
  expect(get).toHaveBeenCalledTimes(1);
  now = 31_000;
  await look(song(2));
  expect(get).toHaveBeenCalledTimes(2);
  await look({...song(3), artist: 'Unknown artist'});
  expect(get).toHaveBeenCalledTimes(2);
});

test('the server comes first, and its plain words stay when nothing better is found', async () => {
  const look = vi.fn(async () => [{atMs: 1, text: 'timed'}]);
  const own = [{atMs: 5, text: 'own'}];
  expect(await findLyrics(fakeServer({lyrics: async () => own}), song(1), look)).toEqual(own);
  expect(look).not.toHaveBeenCalled();
  const plain = fakeServer({lyrics: async () => [{text: 'plain'}]});
  expect(await findLyrics(plain, song(1), look)).toEqual([{atMs: 1, text: 'timed'}]);
  expect(await findLyrics(plain, song(1), async () => [{text: 'other'}])).toEqual([{text: 'plain'}]);
  expect(await findLyrics(plain, song(1), async () => { throw new Error('offline'); })).toEqual([{text: 'plain'}]);
  const broken = fakeServer({lyrics: async () => { throw new Error('no'); }});
  expect(await findLyrics(broken, song(1), look)).toEqual([{atMs: 1, text: 'timed'}]);
  await expect(findLyrics(broken, song(1), async () => [])).rejects.toThrow('no');
});

const file = (first: number): string => [
  "version: '1.0'", 'metadata:', '  title: x', 'lines:',
  `- text: One it's`, `  start_ms: ${first}`, `  end_ms: ${first + 900}`, '  words:',
  "  - text: 'One '", `    start_ms: ${first}`, "  - text: 'it''s'", `    start_ms: ${first + 400}`,
  '- text: Two', '  start_ms: 4000', '  words:', '  - text: "Two"', '    start_ms: 4010',
  'plain: |-', '  - text: not this', '    start_ms: 1',
].join('\n');
const inTime = "[00:01.50]One it's\n[00:03.00]\n[00:04.00]Two";

test('the time of each word is read, at either depth', () => {
  const want = [
    {atMs: 1500, text: "One it's", words: [{atMs: 1500, text: 'One '}, {atMs: 1900, text: "it's"}]},
    {atMs: 4000, text: 'Two', words: [{atMs: 4010, text: 'Two'}]},
  ];
  expect(readWords(file(1500))).toEqual(want);
  const deeper = file(1500).split('\n').map((row) => (/^( |-)/.test(row) ? `  ${row}` : row)).join('\n');
  expect(readWords(deeper)).toEqual(want);
  expect(readWords('nonsense')).toEqual([]);
});

test('takes a version with timed words, but only when it runs along with the song', async () => {
  const s = song(1);
  const duration = s.durationMs / 1000;
  const from = (first: number) => createLrclib({get: (async (url: string) => url.includes('/api/get')
    ? answer({duration, syncedLyrics: inTime})
    : answer([{duration, syncedLyrics: inTime.replace('01.50', `0${first / 1000}`), lyricsfile: file(first)}])) as never});
  const lines = await from(1500)(s);
  expect(lines.map((line) => line.words?.length)).toEqual([2, undefined, 1]);
  expect(lines[1].text).toBe('♪');
  const late = createLrclib({get: (async (url: string) => url.includes('/api/get')
    ? answer({duration, syncedLyrics: '[00:09.00]One it\'s\n[00:14.00]Two'})
    : answer([{duration, syncedLyrics: inTime, lyricsfile: file(1500)}])) as never});
  expect((await late(s)).map((line) => line.atMs)).toEqual([9000, 14000]);
});

test('timed lyrics of the server get timed words when they fit', async () => {
  const words = readWords(file(1500));
  expect(await findWords([{atMs: 1600, text: "One it's"}, {atMs: 4100, text: 'Two'}], song(1), async () => words)).toEqual(words);
  expect(await findWords([{atMs: 7000, text: "One it's"}, {atMs: 9000, text: 'Two'}], song(1), async () => words)).toBeNull();
  expect(await findWords([{atMs: 1600, text: 'Other'}], song(1), async () => words)).toBeNull();
  expect(await findWords([{atMs: 1600, text: "One it's"}], song(1), async () => { throw new Error('offline'); })).toBeNull();
});

test('player: the words light up as they are sung', async () => {
  const words = [{atMs: 0, text: 'Now '}, {atMs: 3_600_000, text: 'later'}];
  show(await fakeApp({
    server: fakeServer({lyrics: async () => [{atMs: 0, text: 'Now later'}]}),
    lyrics: async () => [{atMs: 0, text: 'Now later', words}],
  }));
  act(() => { app.player.play(songs, {context: {type: 'songs', name: 'x'}}); app.go({name: 'player'}); });
  await screen.findByText('Now later');
  click('Lyrics');
  await waitFor(() => expect(document.querySelector('.lyrics .later')?.textContent).toBe('later'));
  expect(document.querySelector('.lyrics p')!.textContent).toBe('Now later');
});

test('player: looks online only once the lyrics are open, and not when switched off', async () => {
  const lyrics = vi.fn(async () => [{atMs: 0, text: 'From LRCLIB'}]);
  const a = await fakeApp({server: fakeServer({lyrics: async () => []}), lyrics});
  show(a);
  act(() => { app.player.play(songs, {context: {type: 'songs', name: 'x'}}); app.go({name: 'player'}); });
  await screen.findByText('No lyrics for this song.');
  expect(lyrics).not.toHaveBeenCalled();
  click('Lyrics');
  await screen.findByText('From LRCLIB');
  act(() => { app.back(); });
  click('Settings');
  fireEvent.click(screen.getByRole('checkbox', {name: /Find lyrics/}));
  await waitFor(() => expect(app.settings.get().findLyrics).toBe(false));
  lyrics.mockClear();
  act(() => app.go({name: 'player'}));
  click('Lyrics');
  await screen.findByText('No lyrics for this song.');
  expect(lyrics).not.toHaveBeenCalled();
});
