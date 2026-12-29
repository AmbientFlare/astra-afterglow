import type {MusicServer} from '../shared';
import type {Untagged} from './genreGuess';

export interface Saved {
  /** Songs that got their genre, or turned out to have one by now. */
  done: Set<string>;
  failed: number;
}

/** Songs one by one, then their album. A song that fails does not stop the rest. */
export async function saveGenres(
  server: MusicServer,
  rows: Untagged[],
  step: (done: number) => void,
  go: () => boolean,
): Promise<Saved> {
  const saved: Saved = {done: new Set(), failed: 0};
  const set = server.setGenre?.bind(server);
  if (set === undefined) return saved;
  for (const row of rows) {
    for (const song of row.songs) {
      if (!go()) return saved;
      await set(song.id, row.genre).then(
        () => saved.done.add(song.id),
        () => void (saved.failed += 1),
      );
      step(saved.done.size + saved.failed);
    }
    // The songs are what counts: the server may work the album out by itself.
    if (row.albumId && row.songs.some((song) => saved.done.has(song.id))) {
      await set(row.albumId, row.genre).catch(() => false);
    }
  }
  return saved;
}

const cell = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** For servers that only read genres from the music files: a table to use with a tagging program. */
export function genreTable(rows: Untagged[]): string {
  const lines = rows.flatMap((row) => row.songs.map((s) => [s.artist, s.album, s.title, row.genre].map(cell).join(',')));
  // The mark at the start makes spreadsheets read names like "Beyoncé" right.
  return `\ufeff${['Artist,Album,Title,Genre', ...lines].join('\r\n')}\r\n`;
}
