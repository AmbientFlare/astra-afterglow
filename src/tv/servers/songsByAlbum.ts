import type {Album, Page, Song} from '../core/types';

/** Albums read at the same time: quick to fill a screen, light on a small server. */
const AT_ONCE = 10;

/** Every song, for servers that can search songs but not list them all. Reads only as many albums as it needs. */
export function songsByAlbum(
  albums: (offset: number, limit: number) => Promise<Page<Album>>,
  songsOf: (albumId: string) => Promise<Song[]>,
): (offset: number, limit: number) => Promise<Page<Song>> {
  const songs: Song[] = [];
  let albumsRead = 0;
  let done = false;
  let last: Promise<unknown> = Promise.resolve();

  async function read(offset: number, limit: number): Promise<Page<Song>> {
    // One more than asked for, to know if there is a next page.
    while (!done && songs.length <= offset + limit) {
      const page = await albums(albumsRead, AT_ONCE);
      const found = await Promise.all(page.items.map((album) => songsOf(album.id)));
      // Counted only once all of them arrived, so a lost connection skips nothing.
      songs.push(...found.flat());
      albumsRead += page.items.length;
      done = !page.hasMore || !page.items.length;
    }
    return {items: songs.slice(offset, offset + limit), hasMore: songs.length > offset + limit};
  }

  return (offset, limit) => {
    // One at a time: two readers would each add the same albums.
    const mine = last.then(() => read(offset, limit));
    last = mine.catch(() => undefined);
    return mine;
  };
}
