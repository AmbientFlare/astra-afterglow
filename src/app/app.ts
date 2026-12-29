import type {Desk} from './desk';
import type {AppRoute, AppSettings, DjTab, Menu, SavedPlaylist} from '../contracts';
import {
  createPlayer,
  type Engine,
  type MusicServer,
  type Player,
  type Playlist,
  type ServerProfile,
  type Servers,
  type Song,
} from '../shared';
import type {Blobs} from '../store/blobs';
import type {Pictures} from './pictures';
import {createEventSaver, type EventSaver, type Progress} from '../store/eventSaver';
import {createOwnFiles, type OwnFiles} from '../store/ownFiles';
import {createSettings, mostMix, type KeyValue} from '../store/settings';
import {createStore, type Store} from '../store/store';
import type {Access} from '../servers/access';
import type {FindLyrics} from '../servers/lrclib';
import {withSaved} from '../servers/withSaved';
import {plainWords} from '../servers/words';
import type {GrabBox} from '../sound/grabBox';
import type {PadBox} from '../sound/padBox';
import type {Performer} from '../sound/performer';
import {createLocalMusic, type LocalMusic} from '../local/localMusic';
import {LOCAL} from '../local/localServer';
import type {Feel} from './endless';
import {createDiscovery} from './discover';
import {comeBack} from './comeBack';
import {keepGoing, oneByOne} from './keepGoing';
import {moveInQueue} from './queueMove';
import {applyQueueEnd} from './run';

/** Where the signed-in server profile lives, so the next start finds it. */
export const PROFILE_KEY = 'afterglow.server';
/** The login that waits while the music on this computer plays. */
const OTHER_KEY = 'afterglow.other';

/** Closer to the next song than this, the queue's next song is not swapped for another. */
const TOO_LATE_MS = 15_000;

export interface View {
  stack: AppRoute[];
  menu: Menu;
  menuSong: Song | null;
  /** Plays menuSong where it stands in its list. */
  menuPlay: (() => void) | null;
  /** What the playlist dialog adds. */
  menuSongs: Song[];
  /** Goes up when a playlist was made or changed, so lists of them load again. */
  playlistsAt: number;
  /** Goes up when songs came or went, so that the lists of them start over. */
  libraryAt: number;
  djTab: DjTab;
  black: boolean;
  showOpen: boolean;
  notice: string;
  server: MusicServer | null;
  /** Songs by someone new to this person that were added by themselves, and the artist each was picked to follow. */
  news: Record<string, string>;
}

export type Dj = Performer & {pads: PadBox; desk?: Desk; grabs?: GrabBox};

export interface AppDeps {
  kv: KeyValue;
  servers: Servers;
  /** `leftMs` knows where the music is over, which can be before the file is. */
  engine: Engine & {leftMs?(): number};
  access: Access;
  blobs: Blobs;
  /** The buttons that change the sound; missing where there is no real sound. */
  dj?: Dj;
  /** Looks through a music folder; missing where there are none. */
  scan?: Parameters<typeof createLocalMusic>[0]['scan'];
  /** Listens to the first part of a song, for finding others like it. */
  feel?: (song: Song, server: MusicServer) => Promise<Feel | null>;
  /** Looks for lyrics the server does not have. */
  lyrics?: FindLyrics;
}

export interface App {
  settings: Store<AppSettings>;
  view: Store<View>;
  player: Player;
  /** For songs the person picked: they come before the ones that only keep the music going. */
  addToQueue(songs: Song[]): void;
  moveInQueue(key: string, to: number): void;
  servers: Servers;
  access: Access;
  dj: Dj | null;
  /** Looks for lyrics online; null while that is switched off. */
  lookForLyrics(): FindLyrics | null;
  files: OwnFiles;
  saver: EventSaver;
  /** What the visuals can show; connectPictures fills it. */
  pictures: Store<Pictures>;
  /** These songs went into a playlist, so more like them is welcome. */
  liked(songs: Song[]): void;
  /** Songs that go with this one. The server in view keeps these from the player, see `oneByOne`. */
  similar(song: Song, limit: number): Promise<Song[]>;
  /** Starts over with learning what this person likes. */
  forgetTaste(): Promise<void>;
  /** The saved keys of the server in view; empty while signed out. */
  saved(): {songs: ReadonlySet<string>; arts: ReadonlySet<string>};
  go(route: AppRoute): void;
  back(): boolean;
  notify(message: string): void;
  signedIn(profile: ServerProfile): Promise<void>;
  signOut(): Promise<void>;
  /** The music folders on this computer. */
  local: LocalMusic | null;
  /** Plays from the music folders. The login to the server stays for later. */
  useLocal(): Promise<void>;
  /** The server that waits while the music folders play. */
  waiting(): ServerProfile | null;
  /** Back from the music folders to that server, or to signing in. */
  useServer(): Promise<void>;
  saveForEvent(playlist: Playlist, on: (p: Progress) => void, signal?: AbortSignal): Promise<SavedPlaylist>;
}

function readProfile(raw: string | null): ServerProfile | null {
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ServerProfile) : null;
  } catch {
    return null;
  }
}

export async function createApp(deps: AppDeps): Promise<App> {
  const settings = createSettings(deps.kv);
  const view = createStore<View>({
    stack: [{name: 'home'}],
    menu: null,
    menuSong: null,
    menuPlay: null,
    menuSongs: [],
    playlistsAt: 0,
    libraryAt: 0,
    djTab: 'music',
    black: false,
    showOpen: false,
    notice: '',
    server: null,
    news: {},
  });

  // The saved song and cover keys of the server in view, as the full
  // `${serverId}/${id}` keys withSaved asks with. withSaved asks these on
  // every stream()/artUrl() call, so a save shows up at once. The bindings are
  // swapped, never mutated in place, so a reader always sees a whole set.
  let savedSongs = new Set<string>();
  let savedArts = new Set<string>();

  const eventSaver = createEventSaver(deps.blobs, deps.engine.canPlay);
  // Removing a save must refill the sets too, so deleted songs lose their
  // saved: address and the queue points back at the internet.
  const saver: EventSaver = {
    save: eventSaver.save,
    list: (serverId) => eventSaver.list(serverId),
    remove: async (id: string): Promise<void> => {
      await eventSaver.remove(id);
      if (await refillSaved(id.split('/')[0])) refreshQueue();
    },
  };
  const files = createOwnFiles(deps.blobs);
  const pictures = createStore<Pictures>({own: [], cover: '', fan: []});

  const notify = (message: string): void => {
    view.set({notice: plainWords(message)});
  };

  // For the server in view, attachServer only refreshes the addresses and
  // keeps the queue; without it, songs already queued keep their old internet
  // address after a save or a remove.
  const refreshQueue = (): void => {
    const server = view.get().server;
    if (server) controller.attachServer(server);
  };

  const storage = {
    getItem: (key: string) => Promise.resolve(deps.kv.getItem(key)),
    setItem: async (key: string, value: string) => deps.kv.setItem(key, value),
    removeItem: (key: string) => {
      deps.kv.removeItem(key);
      return Promise.resolve();
    },
  };
  const discovery = createDiscovery(storage, () => settings.get().discover);

  const controller = createPlayer({
    engine: deps.engine,
    storage,
    taste: discovery.taste,
    settings: () => {
      const s = settings.get();
      return {crossfadeSec: mostMix(s), evenVolume: s.evenVolume};
    },
    onSettings: settings.subscribe,
    notify,
  });

  // What the person adds comes before the songs that were only there to keep the music going.
  const filler = new Set<string>();
  const leftMs = (): number => {
    const {state, positionMs, durationMs} = deps.engine.status();
    // The list ran out, or the song may never come: the next one is needed now.
    if (state === 'idle' || state === 'ended' || state === 'reconnecting' || state === 'error') return 0;
    if (durationMs === 0) return Infinity;
    const mixMs = mostMix(settings.get()) * 1000;
    return (deps.engine.leftMs?.() ?? durationMs - positionMs) - mixMs;
  };
  const addToQueue = (songs: Song[]): void => {
    const {player} = controller;
    const {queue, index} = player.getState();
    // One about to come in is loaded already, so it plays first.
    if (leftMs() > TOO_LATE_MS) {
      for (const {key, song} of queue.slice(index + 1)) {
        if (filler.has(song.id)) player.removeFromQueue(key);
      }
    }
    for (const {id} of songs) filler.delete(id);
    player.addToQueue(songs);
  };

  // Every new list gets the person's choice for its end, wherever it was started.
  let lastContext: unknown = null;
  controller.player.subscribe(() => {
    const s = controller.player.getState();
    const isNew = s.context !== lastContext;
    lastContext = s.context;
    const willStop = (): boolean => {
      const {repeat, moreLikeThis} = controller.player.getState();
      return settings.get().whenQueueEnds !== 'stop' && repeat === 'off' && !moreLikeThis;
    };
    if (!s.context || s.context.type === 'similar' || !(isNew || willStop())) return;
    // Not in the middle of what the player is doing.
    queueMicrotask(() => {
      if (controller.player.getState().context !== s.context || !(isNew || willStop())) return;
      applyQueueEnd(controller.player, settings.get().whenQueueEnds);
    });
  });

  // The sets are rebuilt from the blobs themselves: a cover that failed to
  // download is not marked as saved. Read the keys first, then swap the sets
  // in one go, so they are never empty while waiting. Only swap while that
  // server is still the one in view: a save finishing after a sign-out or a
  // server change must not touch the new sets. A failed read leaves them as
  // they were, and never fails the caller. Returns whether it swapped.
  const refillSaved = async (serverId: string): Promise<boolean> => {
    try {
      const [songKeys, artKeys] = await Promise.all([
        deps.blobs.keys('songs'),
        deps.blobs.keys('art'),
      ]);
      if (view.get().server?.profile.id !== serverId) return false;
      const prefix = `${serverId}/`;
      const songs = new Set<string>();
      const arts = new Set<string>();
      for (const key of songKeys) if (key.startsWith(prefix)) songs.add(key);
      for (const key of artKeys) if (key.startsWith(prefix)) arts.add(key);
      savedSongs = songs;
      savedArts = arts;
      return true;
    } catch {
      // Stay signed in with whatever the sets held.
      return false;
    }
  };

  /** The server in view, as it answers itself. */
  let plain: MusicServer | null = null;
  keepGoing({
    player: controller.player,
    server: () => plain,
    saved: async (server) => (await eventSaver.list(server.profile.id)).flatMap((list) => list.songs),
    feel: deps.feel,
    leftMs,
    discovery,
    add(song, after) {
      filler.add(song.id);
      if (discovery.isNew(song)) view.set({news: {...view.get().news, [song.id]: after.artist}});
      controller.player.addToQueue([song]);
    },
  });
  comeBack({player: controller.player, server: () => plain});

  const local = deps.scan
    ? await createLocalMusic({
        blobs: deps.blobs,
        scan: deps.scan,
        onChange() {
          const {server, libraryAt, playlistsAt} = view.get();
          if (server?.profile.id !== LOCAL.id) return;
          openServer(LOCAL);
          view.set({libraryAt: libraryAt + 1, playlistsAt: playlistsAt + 1});
        },
      })
    : null;
  const serverOf = (profile: ServerProfile): MusicServer => {
    if (profile.kind !== 'local') return deps.servers.open(profile);
    if (local === null) throw new Error('No music folders here.');
    return local.server;
  };

  const openServer = (profile: ServerProfile): MusicServer => {
    plain = withSaved(serverOf(profile), {
      song: (id: string) => savedSongs.has(id),
      art: (id: string) => savedArts.has(id),
    });
    const server = oneByOne(plain);
    view.set({server});
    controller.attachServer(server);
    return server;
  };

  const signedIn = async (profile: ServerProfile): Promise<void> => {
    deps.kv.setItem(PROFILE_KEY, JSON.stringify(profile));
    openServer(profile);
    await refillSaved(profile.id);
    view.set({stack: [{name: 'home'}], menu: null, menuSong: null});
  };

  const signOut = async (): Promise<void> => {
    const server = view.get().server;
    // Clear this computer first.
    deps.kv.removeItem(PROFILE_KEY);
    savedSongs.clear();
    savedArts.clear();
    plain = null;
    controller.player.stop();
    controller.attachServer(null);
    view.set({server: null, stack: [{name: 'home'}], menu: null, menuSong: null, notice: '', news: {}});
    // Then tell the server, and ignore whatever it answers.
    if (server) {
      try {
        await server.signOut();
      } catch {
        // The login is gone here either way.
      }
      // The browser forgets the address too.
      await deps.access.giveBack?.(server.profile.baseUrl);
    }
  };

  const waiting = (): ServerProfile | null => readProfile(deps.kv.getItem(OTHER_KEY));
  const useLocal = async (): Promise<void> => {
    const now = view.get().server?.profile;
    if (now && now.kind !== 'local') deps.kv.setItem(OTHER_KEY, JSON.stringify(now));
    await signedIn(LOCAL);
    void local?.rescan();
  };
  const useServer = async (): Promise<void> => {
    const other = waiting();
    if (other === null) return signOut();
    deps.kv.removeItem(OTHER_KEY);
    await signedIn(other);
  };

  const saveForEvent = async (
    playlist: Playlist,
    on: (p: Progress) => void,
    signal?: AbortSignal,
  ): Promise<SavedPlaylist> => {
    const server = view.get().server;
    if (!server) throw new Error('Sign in first.');
    const {songs} = await server.playlist(playlist.id);
    try {
      return await saver.save(server, playlist, songs, on, signal);
    } finally {
      // Even a save that failed some songs leaves the saved ids changed, and
      // songs already in the queue must point at the new addresses.
      if (await refillSaved(server.profile.id)) refreshQueue();
    }
  };

  const go = (route: AppRoute): void => {
    const stack = view.get().stack;
    // Asking for the screen already up must not make Back do nothing.
    const same = JSON.stringify(stack[stack.length - 1]) === JSON.stringify(route);
    view.set({stack: same ? stack : [...stack, route], menu: null});
  };

  const back = (): boolean => {
    const stack = view.get().stack;
    if (stack.length <= 1) return false;
    view.set({stack: stack.slice(0, -1)});
    return true;
  };

  // Open the saved login, if there is one. A damaged one is removed and the
  // app starts signed out.
  const raw = deps.kv.getItem(PROFILE_KEY);
  if (raw !== null) {
    try {
      const profile = readProfile(raw);
      if (profile === null) throw new Error('Not a saved login.');
      openServer(profile);
      await refillSaved(profile.id);
      // Songs may have come or gone since the last time.
      if (profile.kind === 'local') void local?.rescan();
    } catch {
      deps.kv.removeItem(PROFILE_KEY);
    }
  }

  return {
    settings,
    view,
    player: controller.player,
    addToQueue,
    moveInQueue(key, to) {
      const moved = controller.player.getState().queue.find((one) => one.key === key);
      // Put there by hand, so it is the person's own song now.
      if (moved) filler.delete(moved.song.id);
      moveInQueue(controller.player, key, to);
    },
    servers: deps.servers,
    access: deps.access,
    dj: deps.dj ?? null,
    lookForLyrics: () => (settings.get().findLyrics ? (deps.lyrics ?? null) : null),
    files,
    pictures,
    saver,
    liked: discovery.liked,
    similar: (song, limit) => plain?.similar(song, limit) ?? Promise.resolve([]),
    forgetTaste: discovery.forget,
    saved: () => ({songs: savedSongs, arts: savedArts}),
    go,
    back,
    notify,
    signedIn,
    signOut,
    local,
    useLocal,
    waiting,
    useServer,
    saveForEvent,
  };
}