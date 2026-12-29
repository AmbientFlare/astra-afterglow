import {isMusic, isOtherMusic, readTags, type Tags} from './tags';

/** What is kept about a song. The song itself stays where it is. */
export interface LocalSong extends Omit<Tags, 'picture'> {
  /** `<folder id>/<path in that folder>` */
  id: string;
  size: number;
  /** When the file was last changed. */
  changed: number;
  codec: string;
  artId?: string;
}
/** A playlist file found between the music. */
export interface LocalList {
  id: string;
  text: string;
}
/** One folder with its files, not the folders in it. `path` is '' or ends in '/'. */
export interface Level {
  path: string;
  files: Array<{name: string; open(): Promise<File>}>;
  /** Some of it could not be read. */
  broken?: boolean;
}
/** A file with its place in the music folder. Files lose it on their way to another thread. */
export interface PathFile {
  path: string;
  file: File;
}
export interface Batch {
  songs: LocalSong[];
  arts: Array<[id: string, picture: Blob]>;
  /** How many songs were looked at so far. */
  seen: number;
}
export interface ScanEnd {
  gone: string[];
  lists: LocalList[];
  /** Songs no browser can play. */
  others: number;
  /** Files that could not be read. */
  failed: number;
}

const AT_ONCE = 6;
const BATCH = 60;
const COVER = /^(cover|folder|front|album|albumart.*)\.(jpe?g|png|webp)$/i;

export async function* levelsOf(dir: FileSystemDirectoryHandle, path = ''): AsyncGenerator<Level> {
  const level: Level = {path, files: []};
  const inside: FileSystemDirectoryHandle[] = [];
  try {
    // The type of values() is missing from TypeScript's own list.
    const all = (dir as unknown as {values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>}).values();
    for await (const one of all) {
      if (one.name.startsWith('.')) continue;
      if (one.kind === 'directory') inside.push(one);
      else level.files.push({name: one.name, open: () => one.getFile()});
    }
  } catch (e) {
    // The whole folder is out of reach: nothing may be taken for gone.
    if (path === '') throw e;
    level.broken = true;
  }
  yield level;
  for (const one of inside) yield* levelsOf(one, `${path}${one.name}/`);
}

/** The same for browsers that hand over a chosen folder as a list of files. */
export async function* levelsIn(files: PathFile[]): AsyncGenerator<Level> {
  const levels = new Map<string, Level>();
  for (const {path: whole, file} of files) {
    const parts = whole.split('/');
    if (parts.some((one) => one.startsWith('.'))) continue;
    const name = parts.pop() ?? file.name;
    const path = parts.map((one) => `${one}/`).join('');
    const level = levels.get(path) ?? {path, files: []};
    levels.set(path, level);
    level.files.push({name, open: async () => file});
  }
  yield* levels.values();
}

/** A short name for a picture, always the same for the same album. */
export function shortName(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Looks through a music folder. Songs that did not change since `known` are not opened again. */
export async function scan(d: {
  folder: string;
  levels: AsyncIterable<Level>;
  /** By song id: `<size> <changed>`. */
  known: Map<string, string>;
  arts: Set<string>;
  /** Makes a picture small enough to keep, or null when it is none. */
  shrink(picture: Blob): Promise<Blob | null>;
  emit(batch: Batch): Promise<void> | void;
}): Promise<ScanEnd> {
  const end: ScanEnd = {gone: [], lists: [], others: 0, failed: 0};
  const left = new Set(d.known.keys());
  const arts = new Set(d.arts);
  let batch: Batch = {songs: [], arts: [], seen: 0};
  const send = async (): Promise<void> => {
    const full = batch;
    batch = {songs: [], arts: [], seen: full.seen};
    await d.emit(full);
  };

  for await (const level of d.levels) {
    const start = `${d.folder}/${level.path}`;
    if (level.broken) for (const id of left) if (id.startsWith(start)) left.delete(id);
    const cover = level.files.find((one) => COVER.test(one.name));
    const todo = level.files.filter((one) => isMusic(one.name));
    end.others += level.files.filter((one) => isOtherMusic(one.name)).length;

    const artOf = async (album: string, own: Blob | undefined): Promise<string | undefined> => {
      const source = own ?? cover;
      if (source === undefined) return undefined;
      const id = shortName(`${start}|${album}`);
      if (arts.has(id)) return id;
      // Taken before waiting, so that the next song of the album does not do it again.
      arts.add(id);
      const small = await d.shrink(own ?? (await cover!.open())).catch(() => null);
      if (small === null) {
        arts.delete(id);
        return undefined;
      }
      batch.arts.push([id, small]);
      return id;
    };

    const work = async (): Promise<void> => {
      for (let one = todo.shift(); one !== undefined; one = todo.shift()) {
        const id = start + one.name;
        const was = left.delete(id);
        try {
          const file = await one.open();
          if (!was || d.known.get(id) !== `${file.size} ${file.lastModified}`) {
            const {picture, ...tags} = await readTags(one.name, file);
            const artId = await artOf(tags.album ?? '', picture);
            batch.songs.push({...tags, id, size: file.size, changed: file.lastModified, artId});
          }
        } catch {
          end.failed++;
        }
        batch.seen++;
        if (batch.songs.length >= BATCH || batch.seen % 500 === 0) await send();
      }
    };
    await Promise.all(Array.from({length: AT_ONCE}, work));

    for (const one of level.files.filter((f) => /\.m3u8?$/i.test(f.name))) {
      const text = await one.open().then((file) => (file.size < 5_000_000 ? file.text() : '')).catch(() => '');
      if (text !== '') end.lists.push({id: start + one.name, text});
    }
  }
  await send();
  end.gone = [...left];
  return end;
}
