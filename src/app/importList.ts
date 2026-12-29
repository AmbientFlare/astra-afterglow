import type {Song} from '../shared';
import type {Match} from '@tv/import/match';
import {readLists, textOf, type WantedList} from '@tv/import/read';

/** The playlists in the files, and the names of files that hold none. */
export async function readFiles(files: File[]): Promise<{lists: WantedList[]; empty: string[]}> {
  const lists: WantedList[] = [];
  const empty: string[] = [];
  for (const file of files) {
    const found = await file.arrayBuffer().then(
      (bytes) => readLists(textOf(new Uint8Array(bytes)), file.name),
      () => [],
    );
    if (found.length === 0) empty.push(file.name);
    lists.push(...found);
  }
  return {lists, empty};
}

/** The songs to save, in the playlist's order. `left` holds the places of doubtful songs to leave out. */
export function chosenSongs(matches: Match[], left: ReadonlySet<number>): Song[] {
  return matches.flatMap((m, i) => (m.song !== undefined && !left.has(i) ? [m.song] : []));
}

export function haveWords(have: number, all: number): string {
  if (have === 0) return 'None of these songs are in your library';
  if (have < all) return `You have ${have} of ${all} songs`;
  return all === 1 ? 'You have the song' : all === 2 ? 'You have both songs' : `You have all ${all} songs`;
}
