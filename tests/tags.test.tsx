import {fireEvent, screen} from '@testing-library/react';
import {expect, test, vi} from 'vitest';
import {guessFromLibrary, guessFromSimilar} from '../src/app/genreGuess';
import {genreTable, saveGenres} from '../src/app/genreSave';
import type {MusicServer} from '../src/shared';
import {fakeApp} from './fakeApp';
import {fakeServer, song} from './fakes';
import {click, show} from './screen';

const make = (n: number, artist: string, album: string, genre?: string) => song(n, {artist, album, albumId: `${artist}-${album}`, genre});
const library = [
  make(1, 'Ann', 'First', 'Rock'), make(2, 'Ann', 'First'),
  make(3, 'Ann', 'Second', 'Rock'), make(4, 'Ann', 'Third'),
  make(5, 'Bob', 'Alone'),
  make(6, 'Cat', 'Mixed', 'Jazz'), make(7, 'Cat', 'Mixed', 'Pop'), make(8, 'Cat', 'Mixed'),
  ...Array.from({length: 12}, (_, i) => make(20 + i, 'Dan', 'Big', 'Pop')),
];
const genres = (rows: {album: string; genre: string}[]) => Object.fromEntries(rows.map((r) => [r.album, r.genre]));
const page = async () => ({items: library, hasMore: false});

test('guesses from the album, then the artist, and stays quiet when they do not agree', () => {
  const {albums, genres: names} = guessFromLibrary(library);
  expect(genres(albums)).toEqual({First: 'Rock', Third: 'Rock', Alone: '', Mixed: ''});
  expect(albums.find((a) => a.album === 'First')?.songs.map((s) => s.id)).toEqual([library[1].id]);
  expect(names[0]).toBe('Pop');
});

test('similar songs only count when they stand out from the whole library', async () => {
  const {albums} = guessFromLibrary(library);
  const with_ = (genre: string) => fakeServer({similar: async () => Array.from({length: 6}, (_, i) => make(50 + i, `X${i}`, 'x', genre))});
  const run = (server: MusicServer) => guessFromSimilar(server, library, albums, () => {}, () => true);
  const jazz = (await run(with_('Jazz'))).find((a) => a.album === 'Alone');
  expect([jazz?.genre, jazz?.unsure]).toEqual(['Jazz', true]);
  expect((await run(with_('Pop'))).find((a) => a.album === 'Alone')?.genre).toBe('');
  const broken = fakeServer({similar: async () => { throw new Error('no'); }});
  expect((await run(broken)).find((a) => a.album === 'Alone')?.genre).toBe('');
});

test('one song that fails does not stop the rest, and Stop does', async () => {
  const rows = guessFromLibrary(library).albums.filter((a) => a.genre !== '');
  const setGenre = vi.fn(async (id: string) => { if (id === library[1].id) throw new Error('no'); return true; });
  const saved = await saveGenres(fakeServer({setGenre}), rows, () => {}, () => true);
  expect([[...saved.done], saved.failed]).toEqual([[library[3].id], 1]);
  const none = await saveGenres(fakeServer({setGenre}), rows, () => {}, () => false);
  expect(none.done.size).toBe(0);
});

test('the list keeps commas and quotes in names', () => {
  const [row] = guessFromLibrary([song(1, {artist: 'A, "B"', album: 'C', title: 'D', genre: undefined})]).albums;
  expect(genreTable([{...row, genre: 'Rock'}])).toBe('\ufeffArtist,Album,Title,Genre\r\n"A, ""B""","C","D","Rock"\r\n');
});

async function open(more: Partial<MusicServer>) {
  const app = await fakeApp({server: fakeServer({songs: page, similar: async () => [], ...more})});
  show(app);
  app.go({name: 'settings'});
  fireEvent.click(await screen.findByRole('button', {name: 'Find songs with no genre'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Look for songs'}));
  await screen.findByRole('heading', {name: '4 songs with no genre'});
}

test('nothing is saved until the person says so, with their own changes', async () => {
  const setGenre = vi.fn(async () => true);
  await open({setGenre, canSetGenre: async () => true});
  expect(setGenre).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', {name: /Third/}));
  fireEvent.change(screen.getByLabelText('Genre for Alone'), {target: {value: 'Folk '}});
  click('Save genres for 2 songs');
  await screen.findByText(/^2 songs saved\./);
  expect(setGenre.mock.calls).toEqual([[library[1].id, 'Rock'], ['Ann-First', 'Rock'], [library[4].id, 'Folk'], ['Bob-Alone', 'Folk']]);
  expect(screen.queryByText(/First/)).toBeNull();
});

test('a server or a login that cannot change songs offers a list instead', async () => {
  await open({});
  expect(screen.getByRole('button', {name: 'Save a list of 2 songs'})).toBeTruthy();
  expect(screen.getByText(/only reads genres from the music files/)).toBeTruthy();
});

test('a login without the right does not get the save button', async () => {
  await open({setGenre: async () => true, canSetGenre: async () => false});
  expect(screen.queryByRole('button', {name: /Save genres/})).toBeNull();
  expect(screen.getByText(/Your login may not change songs/)).toBeTruthy();
});
