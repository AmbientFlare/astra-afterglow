import type {MusicServer} from '../shared';
import type {Blobs} from '../store/blobs';
import {shapeKey} from '../store/savedShapes';
import {createStore, type Store} from '../store/store';
import {buildLibrary, byName, songsInList, type Library, type Mark, type OwnList} from './library';
import {createLocalServer, LOCAL, LOCAL_SONG} from './localServer';
import type {Batch, LocalList, LocalSong, PathFile, ScanEnd} from './scan';
import type {ScanTask} from './scanWorker';

/** A music folder. Without a handle, the browser forgets it when Astra Afterglow closes. */
interface Folder {
  id: string;
  name: string;
  handle?: FileSystemDirectoryHandle;
}
/** What the person picked. */
export type Picked = {name: string; from: FileSystemDirectoryHandle | PathFile[]};

export interface LocalState {
  /** `ready` is false while the browser does not let us read it. */
  folders: Array<{id: string; name: string; ready: boolean; remembered: boolean}>;
  scanning: {seen: number; name: string} | null;
  /** How the last look went, in words. */
  report: string;
  songs: number;
}

export interface LocalMusic {
  state: Store<LocalState>;
  server: MusicServer;
  /** Answers with what is wrong, or ''. Give `id` to choose a known folder again. */
  add(picked: Picked, id?: string): Promise<string>;
  remove(id: string): Promise<void>;
  /** Asks the browser for the folders again. Only works from a click. */
  allow(): Promise<void>;
  rescan(): Promise<void>;
  /** The file behind a `local:` address. */
  file(url: string): Promise<File | undefined>;
}

type Permitted = FileSystemDirectoryHandle & {
  queryPermission(o: {mode: 'read'}): Promise<PermissionState>;
  requestPermission(o: {mode: 'read'}): Promise<PermissionState>;
};
const READ = {mode: 'read'} as const;
const count = (n: number, one: string): string => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;

export async function createLocalMusic(d: {
  blobs: Blobs;
  /** Looks through a folder on another thread. */
  scan(task: ScanTask, on: (batch: Batch) => Promise<void>): Promise<ScanEnd>;
  /** The library is not what it was. */
  onChange(): void;
}): Promise<LocalMusic> {
  const {blobs} = d;
  const folders = new Map((await blobs.all<Folder>('localFolders')).map((one) => [one.id, one]));
  const files = new Map<string, Map<string, File>>();
  const state = createStore<LocalState>({folders: [], scanning: null, report: '', songs: 0});

  // Read from the disk only when it is needed: most people use a server.
  let found: Promise<Map<string, LocalSong>> | null = null;
  const songs = () => (found ??= blobs.all<LocalSong>('localSongs').then((all) => new Map(all.map((one) => [one.id, one]))));
  const marks = new Map((await blobs.all<Mark>('localMarks')).map((one) => [one.id, one]));
  let built: Promise<Library> | null = null;
  const library = () => (built ??= songs().then((all) => buildLibrary([...all.values()], marks)));
  const changed = async (): Promise<void> => {
    built = null;
    state.set({songs: (await songs()).size});
    d.onChange();
  };

  const isReady = async (one: Folder): Promise<boolean> =>
    files.has(one.id) || (await (one.handle as Permitted | undefined)?.queryPermission(READ)) === 'granted';
  const showFolders = async (): Promise<void> => {
    const list = await Promise.all(
      [...folders.values()].map(async (one) => ({
        id: one.id, name: one.name, ready: await isReady(one), remembered: one.handle !== undefined,
      })),
    );
    state.set({folders: list.sort((a, b) => byName(a.name, b.name))});
  };

  /** Pictures that no song shows any more. */
  const tidyArt = async (): Promise<void> => {
    const used = new Set([...(await songs()).values()].map((one) => `${LOCAL.id}/${one.artId}`));
    const keys = (await blobs.keys('art')).filter((key) => key.startsWith(`${LOCAL.id}/`));
    await blobs.change('art', [], keys.filter((key) => !used.has(key)));
  };

  const look = async (folder: Folder): Promise<void> => {
    const from = files.get(folder.id);
    const all = await songs();
    const start = `${folder.id}/`;
    const mine = [...all.values()].filter((one) => one.id.startsWith(start));
    const wasEmpty = all.size === 0;
    let news = 0;
    let shown = false;
    state.set({scanning: {seen: 0, name: folder.name}});
    const end = await d.scan(
      {
        folder: folder.id,
        from: from ? [...from].map(([path, file]) => ({path, file})) : folder.handle!,
        known: new Map(mine.map((one) => [one.id, `${one.size} ${one.changed}`])),
        arts: new Set(mine.flatMap((one) => one.artId ?? [])),
      },
      async (batch) => {
        // Removed while it was being looked through.
        if (!folders.has(folder.id)) return;
        const stale = await Promise.all(batch.songs.filter((one) => all.has(one.id)).map((one) => shapeKey(LOCAL_SONG + one.id)));
        await blobs.change('art', batch.arts.map(([id, blob]) => [`${LOCAL.id}/${id}`, blob]));
        await blobs.change('localSongs', batch.songs.map((one) => [one.id, one]));
        await blobs.change('shapes', [], stale);
        for (const one of batch.songs) all.set(one.id, one);
        news += batch.songs.length;
        state.set({scanning: {seen: batch.seen, name: folder.name}});
        // Something to play while the rest is still being read.
        if (wasEmpty && !shown && news > 0) {
          shown = true;
          await changed();
        }
      },
    );
    if (!folders.has(folder.id)) return;
    await blobs.change('localSongs', [], end.gone);
    for (const id of end.gone) all.delete(id);
    const before = (await blobs.keys('localLists')).filter((id) => id.startsWith(start));
    await blobs.change('localLists', end.lists.map((one) => [one.id, one]), before.filter((id) => !end.lists.some((one) => one.id === id)));
    if (end.gone.length > 0) await tidyArt();
    const parts = [
      `${folder.name}: ${count(news, 'new or changed song')}${end.gone.length > 0 ? `, ${end.gone.length} gone` : ''}.`,
      end.others > 0 ? `${count(end.others, 'song')} of a kind that browsers cannot play.` : '',
      end.failed > 0 ? `${count(end.failed, 'file')} could not be read.` : '',
    ];
    state.set({report: parts.filter((one) => one !== '').join(' ')});
    if (news + end.gone.length + end.lists.length + before.length > 0) await changed();
  };

  // One folder after the other; a second wish waits for its turn.
  let line: Promise<void> = Promise.resolve();
  const lookAt = (ids: string[]): Promise<void> => {
    line = line.then(async () => {
      for (const id of ids) {
        const folder = folders.get(id);
        if (folder === undefined || !(await isReady(folder))) continue;
        await look(folder).catch(() => {
          state.set({report: `${folder.name} could not be read. Is the drive connected?`});
        });
      }
      state.set({scanning: null});
      await showFolders();
    });
    return line;
  };

  const add = async ({name, from}: Picked, id?: string): Promise<string> => {
    if (id !== undefined && folders.get(id)?.name !== name) {
      return `That is another folder. Choose the one named ${folders.get(id)?.name}.`;
    }
    const folder: Folder = {id: id ?? crypto.randomUUID().slice(0, 8), name};
    if (Array.isArray(from)) {
      files.set(folder.id, new Map(from.map((one) => [one.path, one.file])));
    } else {
      for (const other of folders.values()) {
        if (other.id === id || other.handle === undefined) continue;
        if ((await other.handle.resolve(from)) !== null) return `${name} is already in your music.`;
        if ((await from.resolve(other.handle)) !== null) {
          return `${name} holds ${other.name}, which is already in your music. Remove ${other.name} first.`;
        }
      }
      folder.handle = from;
    }
    folders.set(folder.id, folder);
    await blobs.put('localFolders', folder.id, folder);
    await showFolders();
    void lookAt([folder.id]);
    return '';
  };

  const own = {
    async lists() {
      const lib = await library();
      const all = await blobs.all<OwnList | LocalList>('localLists');
      return all
        .map((one) =>
          'text' in one
            ? {id: one.id, name: one.id.split('/').pop()!.replace(/\.[^.]+$/, ''), editable: false, songs: songsInList(one, lib)}
            : {id: one.id, name: one.name, editable: true, songs: one.songs.flatMap((id) => lib.byId.get(id) ?? [])},
        )
        .filter((one) => one.editable || one.songs.length > 0)
        .sort((a, b) => byName(a.name, b.name));
    },
  };

  const local: LocalMusic = {
    state,
    server: createLocalServer({
      library,
      lists: own.lists,
      marks,
      async mark(id, change) {
        const mark = {...(marks.get(id) ?? {id}), ...change};
        marks.set(id, mark);
        await blobs.put('localMarks', id, mark);
      },
      saveList: (list) => blobs.put('localLists', list.id, list),
      removeList: (id) => blobs.remove('localLists', id),
    }),
    add,
    async remove(id) {
      folders.delete(id);
      files.delete(id);
      await blobs.remove('localFolders', id);
      const all = await songs();
      const start = `${id}/`;
      const gone = [...all.keys()].filter((one) => one.startsWith(start));
      for (const one of gone) all.delete(one);
      await blobs.change('localSongs', [], gone);
      await blobs.change('localLists', [], (await blobs.keys('localLists')).filter((one) => one.startsWith(start)));
      await tidyArt();
      state.set({report: ''});
      await showFolders();
      await changed();
    },
    async allow() {
      const ids: string[] = [];
      for (const one of folders.values()) {
        if (one.handle === undefined || (await isReady(one))) continue;
        if ((await (one.handle as Permitted).requestPermission(READ)) === 'granted') ids.push(one.id);
      }
      await showFolders();
      void lookAt(ids);
    },
    rescan: () => lookAt([...folders.keys()]),
    async file(url) {
      const [id, ...path] = url.slice(LOCAL_SONG.length).split('/');
      const given = files.get(id);
      if (given) return given.get(path.join('/'));
      const folder = folders.get(id);
      if (folder === undefined) return undefined;
      if (!(await isReady(folder))) throw new DOMException('The folder is locked.', 'NotAllowedError');
      try {
        let at = folder.handle!;
        for (const part of path.slice(0, -1)) at = await at.getDirectoryHandle(part);
        return await (await at.getFileHandle(path[path.length - 1])).getFile();
      } catch (e) {
        if (e instanceof DOMException && e.name === 'NotFoundError') return undefined;
        throw e;
      }
    },
  };
  await showFolders();
  if (folders.size > 0) state.set({songs: (await songs()).size});
  return local;
}
