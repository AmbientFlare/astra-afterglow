import {hasWords, isTimed, runAlong, type FindLyrics, type WordLine} from '../servers/lrclib';
import type {MusicServer, Song} from '../shared';

/** The server's own lyrics, unless it has none that follow the song and `look` does better. */
export async function findLyrics(server: MusicServer, song: Song, look: FindLyrics | null): Promise<WordLine[]> {
  if (look === null) return server.lyrics(song);
  let own: WordLine[] = [];
  let problem: unknown;
  try {
    own = await server.lyrics(song);
  } catch (error) {
    problem = error;
  }
  if (isTimed(own)) return own;
  const found = await look(song).catch(() => []);
  if (own.length > 0 && !isTimed(found)) return own;
  if (found.length === 0 && problem !== undefined) throw problem;
  return found;
}

/** The same lyrics with a time for each word, when somebody worked that out for this recording. */
export async function findWords(own: WordLine[], song: Song, look: FindLyrics): Promise<WordLine[] | null> {
  const found = await look(song).catch(() => []);
  return hasWords(found) && runAlong(own, found) ? found : null;
}
