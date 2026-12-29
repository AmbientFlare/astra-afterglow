import {describe, expect, test} from 'vitest';
import type {Song} from '../src/tv/core/types';
import {matchAll, pick} from '../src/tv/import/match';
import {csvRows, readLists, type Wanted} from '../src/tv/import/read';

const song = (title: string, artist: string, album = 'Album', seconds = 200): Song => ({
  id: `${title}/${artist}/${album}`, title, artist, album, durationMs: seconds * 1000, codec: 'mp3', container: 'mp3',
});
const want = (title: string, artist: string, album = 'Album', seconds?: number): Wanted => ({
  title, artist, album, durationMs: seconds && seconds * 1000,
});
const verdict = (w: Wanted, ...songs: Song[]) => pick(w, songs).verdict;

describe('the same song, written differently', () => {
  test.each([
    [want('Café del Mar', 'Beyoncé', 'Album', 200), song('Cafe Del Mar', 'BEYONCE')],
    [want('Don’t Stop', 'The Band', 'Album', 200), song("Don't Stop", 'Band')],
    [want('Hurt - 2011 Remaster', 'Ann', 'Hits', 201), song('Hurt', 'Ann')],
    [want('Hurt (Remastered 2009)', 'Ann', 'Hits', 201), song('Hurt', 'Ann')],
    [want('Go (feat. Bob)', 'Ann, Bob', 'Album', 200), song('Go', 'Ann feat. Bob')],
    [want('Go (with Bob)', 'Ann', 'Album', 200), song('Go', 'Ann')],
    [want('You and Me', 'Ann & Bob', 'Album', 200), song('You & Me', 'Ann and Bob')],
    [want('Smile', 'Tyler, The Creator', 'Album', 200), song('Smile', 'Tyler, The Creator')],
    [want('夜に駆ける', 'YOASOBI', 'Album', 200), song('夜に駆ける', 'YOASOBI')],
    [want('Hurt', 'Ann'), song('Hurt', 'Ann')],
    [want('Hurt', 'Ann', 'Album (Deluxe Edition)'), song('Hurt', 'Ann')],
  ])('%j', (w, s) => expect(verdict(w, s)).toBe('sure'));
});

describe('another song', () => {
  test.each([
    [want('Hurt', 'Ann', 'Album', 200), song('Hurt', 'Bob')],
    [want('Hurt', 'Various Artists', 'Album', 200), song('Hurt', 'Various Artists')],
    [want('Hurt', 'Ann', 'Album', 200), song('Hurt (Karaoke Version)', 'Ann')],
    [want('Dancing with Myself', 'Ann', 'Album', 200), song('Dancing', 'Ann')],
    [want('夜', 'Ann', 'Album', 200), song('朝', 'Ann')],
    [want('Part 1', 'Ann', 'Album', 200), song('Part 2', 'Ann')],
  ])('%j', (w, s) => expect(verdict(w, s)).toBe('missing'));
});

describe('worth a look', () => {
  test.each([
    [want('Hurt', 'Ann', 'Album', 200), song('Hurt (Live)', 'Ann'), /live/],
    [want('Hurt', 'Ann', 'Studio', 200), song('Hurt', 'Ann', 'Live at Home'), /live/],
    [want('Hurt - Club Remix', 'Ann', 'Album', 200), song('Hurt', 'Ann'), /remix/],
    [want('Hurt', 'Ann', 'Album', 200), song('Hurt', 'Ann', 'Album', 230), /30 seconds longer/],
    [want('Hurt', 'Ann', 'Hits'), song('Hurt', 'Ann'), /another album/],
    [want('Colour My World', 'Ann', 'Album', 200), song('Color My World', 'Ann'), /spelled/],
  ])('%j', (w, s, why) => expect(pick(w, [s])).toMatchObject({verdict: 'check', why: expect.stringMatching(why)}));
});

test('a title with "live" in it is not a live recording', () => {
  expect(verdict(want('Live Forever', 'Ann', 'Album', 200), song('Live Forever', 'Ann'))).toBe('sure');
});

test('takes the studio version over the live one, then the right album', () => {
  const songs = [song('Hurt (Live)', 'Ann'), song('Hurt', 'Ann', 'Hits'), song('Hurt', 'Ann', 'Album')];
  expect(pick(want('Hurt', 'Ann', 'Album', 200), songs).song?.album).toBe('Album');
  expect(pick(want('Hurt - Live', 'Ann', 'Other', 200), songs).song?.title).toBe('Hurt (Live)');
});

test('keeps order and repeats, and a server that fails is not a missing song', async () => {
  const progress: number[] = [];
  const list = ['a', 'bad', 'none', 'a'].map(t => want(t, 'Ann'));
  const found = await matchAll({
    findSongs: async title => {
      if (title === 'bad') {
        throw new Error('off');
      }
      return title === 'a' ? [song('a', 'Ann')] : [];
    },
  }, list, n => progress.push(n));
  expect(found.map(m => m.verdict)).toEqual(['sure', 'unknown', 'missing', 'sure']);
  expect(progress).toEqual([1, 2, 3, 4]);
});

describe('files', () => {
  test("Spotify's own download, with podcasts left out", () => {
    const file = JSON.stringify({playlists: [
      {name: 'Gym', items: [
        {track: {trackName: 'A', artistName: 'Ann', albumName: 'X', trackUri: 'u'}},
        {track: null, episode: {episodeName: 'Talk'}},
        {track: null, localTrack: {trackName: 'B', artistName: 'Bob', albumName: ''}},
      ]},
      {name: 'Empty', items: []},
    ]});
    expect(readLists(file, 'Playlist1.json')).toEqual([
      {name: 'Gym', songs: [{title: 'A', artist: 'Ann', album: 'X'}, {title: 'B', artist: 'Bob', album: ''}]},
    ]);
  });
  test('CSV, whatever order its columns are in', () => {
    const one = '\uFEFF"Track URI","Track Name","Artist Name(s)","Album Name","Track Duration (ms)"\r\n"u","Say ""Hi"", Ann","Ann, Bob","X","200000"\r\n';
    const two = 'Duration (ms),Album Name,Artist Name(s),Track Name\n200000,X,"Ann, Bob","Say ""Hi"", Ann"';
    const songs = [{title: 'Say "Hi", Ann', artist: 'Ann, Bob', album: 'X', durationMs: 200000}];
    expect(readLists(one, 'my_gym_mix.csv')).toEqual([{name: 'my gym mix', songs}]);
    expect(readLists(two, 'C:\\files\\gym.csv')).toEqual([{name: 'gym', songs}]);
  });
  test('line breaks inside quotes', () => expect(csvRows('a,"b\nc"\nd,')).toEqual([['a', 'b\nc'], ['d', '']]));
  test.each(['', '{', '{"a":1}', 'hello', '[1]', 'a,b\n1,2'])('nothing in %j', f => expect(readLists(f, 'x.csv')).toEqual([]));
});
