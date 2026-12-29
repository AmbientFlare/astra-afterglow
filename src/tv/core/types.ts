/** Shared contract. Owned by the lead: helpers propose changes, never edit. */

// ---------- Library ----------
export type ServerKind = 'subsonic' | 'jellyfin' | 'emby' | 'local';

export interface Artist {
  id: string;
  name: string;
  albumCount?: number;
  artId?: string;
  favorite?: boolean;
}
export interface Album {
  id: string;
  name: string;
  artist: string;
  artistId?: string;
  year?: number;
  songCount?: number;
  durationMs?: number;
  genre?: string;
  artId?: string;
  favorite?: boolean;
}
export interface Song {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album: string;
  albumId?: string;
  track?: number;
  disc?: number;
  durationMs: number;
  /** Lower case: mp3, aac, alac, flac, opus, vorbis, wav, wma, ape, wavpack… */
  codec: string;
  /** Lower case file container: mp3, m4a, flac, ogg, wav… */
  container: string;
  /** In kbps, when the server says. */
  bitRate?: number;
  /** When the server says. More than 2 is surround. */
  channels?: number;
  genre?: string;
  artId?: string;
  favorite?: boolean;
  gain?: {trackDb?: number; albumDb?: number; trackPeak?: number; albumPeak?: number};
}
export interface Playlist {
  id: string;
  name: string;
  songCount?: number;
  durationMs?: number;
  artId?: string;
  /** False when the server says it cannot be changed (smart lists, others'). */
  editable: boolean;
}
export interface Genre {
  id: string;
  name: string;
  /** Every tag on the server that includes this genre, when there can be several. */
  ids?: string[];
}
/** total is absent when the server cannot say (Subsonic album lists). */
export interface Page<T> {
  items: T[];
  total?: number;
  hasMore: boolean;
}
export interface LyricLine {
  /** Absent for lyrics without timing. */
  atMs?: number;
  text: string;
}
export type AlbumSort = 'name' | 'artist' | 'newest' | 'recent' | 'frequent' | 'random';

// ---------- Servers ----------
/** What detection found at an address, before sign-in. */
export interface FoundServer {
  kind: ServerKind;
  /** Name to show, e.g. "Navidrome", "Jellyfin", "gonic". */
  product: string;
  version?: string;
  baseUrl: string;
  serverId?: string;
  /** What the sign-in screen should offer, best first. */
  signIn: Array<'password' | 'quickConnect' | 'apiKey'>;
  /** True when a password would cross a public network unencrypted. */
  insecure: boolean;
}
export type DetectResult =
  | {ok: true; servers: FoundServer[]}
  | {ok: false; reason: 'unreachable' | 'notMusic' | 'loginPage' | 'tls'; message: string};

export type Credentials =
  | {type: 'password'; userName: string; password: string}
  | {type: 'apiKey'; key: string};

/** Saved between runs. Never holds a password. */
export interface ServerProfile {
  id: string;
  kind: ServerKind;
  product: string;
  baseUrl: string;
  serverId?: string;
  userId?: string;
  userName: string;
  deviceId: string;
  secret:
    | {type: 'token'; token: string}
    | {type: 'saltToken'; salt: string; token: string}
    | {type: 'apiKey'; key: string};
  /** OpenSubsonic extensions, or plugin names found after sign-in. */
  extensions: string[];
}
export class ServerError extends Error {
  constructor(
    public reason: 'auth' | 'unreachable' | 'notFound' | 'unsupported' | 'server',
    message: string,
  ) {
    super(message);
  }
}

export interface StreamSource {
  url: string;
  headers?: Record<string, string>;
  codec: string;
  container: string;
  /** True when the server converts, so length and seeking are not exact. */
  converted: boolean;
}

/** Everything the app asks of a server. Failures reject with ServerError. */
export interface MusicServer {
  readonly profile: ServerProfile;
  artists(offset: number, limit: number): Promise<Page<Artist>>;
  artist(id: string): Promise<{artist: Artist; albums: Album[]; bio?: string}>;
  topSongs(artist: Artist, limit: number): Promise<Song[]>;
  albums(q: {sort: AlbumSort; genre?: Genre; favorite?: boolean; offset: number; limit: number}): Promise<Page<Album>>;
  album(id: string): Promise<{album: Album; songs: Song[]}>;
  songs(q: {genre?: Genre; favorite?: boolean; random?: boolean; offset: number; limit: number}): Promise<Page<Song>>;
  genres(): Promise<Genre[]>;
  playlists(): Promise<Playlist[]>;
  playlist(id: string): Promise<{playlist: Playlist; songs: Song[]}>;
  createPlaylist(name: string, songIds: string[]): Promise<Playlist>;
  addToPlaylist(id: string, songIds: string[]): Promise<void>;
  /** Songs that could be this one, for matching a playlist from elsewhere. Close is enough. */
  findSongs(title: string, artist: string): Promise<Song[]>;
  /** `at` is the row as shown. Fails, changing nothing, if another song is there by now. */
  removeFromPlaylist(id: string, song: Song, at: number): Promise<void>;
  /** The song ends up on row `to`. Fails like removeFromPlaylist. */
  movePlaylistSong(id: string, song: Song, at: number, to: number): Promise<void>;
  /** Missing where the server has no safe way to do it. */
  renamePlaylist?(id: string, name: string): Promise<void>;
  /** Whether this login may change what the server says about a song. Missing where no app can. */
  canSetGenre?(): Promise<boolean>;
  /** Fills in the genre of a song or album. False, changing nothing, if it has one by now. */
  setGenre?(id: string, genre: string): Promise<boolean>;
  /** The list only. Its songs stay in the library. */
  deletePlaylist(id: string): Promise<void>;
  search(text: string, limit: number): Promise<{artists: Artist[]; albums: Album[]; songs: Song[]}>;
  setFavorite(kind: 'artist' | 'album' | 'song', id: string, on: boolean): Promise<void>;
  /** Best match the server offers: sonic match, then similar songs, then genre. */
  similar(song: Song, limit: number): Promise<Song[]>;
  lyrics(song: Song): Promise<LyricLine[]>;
  /** Original file if `direct` can play its codec/container, else converted. */
  stream(song: Song, direct: (codec: string, container: string) => boolean): StreamSource;
  /** size: 200, 400 or 800. */
  artUrl(artId: string, size: number): string;
  /** Wide pictures of the artist; empty when the server has none. */
  fanArt(artistId: string): Promise<string[]>;
  /** The artist's own picture, only when the server really has one. */
  portrait(artistId: string): Promise<string | undefined>;
  report(e: {song: Song; type: 'start' | 'progress' | 'pause' | 'stop'; positionMs: number; playedMs: number}): Promise<void>;
  signOut(): Promise<void>;
}

/** Exported by src/servers/index.ts */
export interface Servers {
  detect(address: string): Promise<DetectResult>;
  signIn(server: FoundServer, creds: Credentials): Promise<ServerProfile>;
  /** Jellyfin only. done resolves once the person approves the code. */
  quickConnect(server: FoundServer): Promise<{code: string; done: Promise<ServerProfile>; cancel(): void}>;
  open(profile: ServerProfile): MusicServer;
}

// ---------- Player ----------
export type PlayContext =
  | {type: 'album' | 'playlist' | 'artist' | 'genre'; id: string; name: string}
  | {type: 'songs'; name: string}
  | {type: 'similar'; seed: Song};
export interface QueueEntry {
  /** Unique per row, so the same song can be queued twice. */
  key: string;
  song: Song;
}
export type PlayerPhase = 'idle' | 'loading' | 'playing' | 'paused' | 'reconnecting' | 'soundStuck' | 'error';
export interface PlayerState {
  phase: PlayerPhase;
  /** Plain words for the person when phase is error, or paused because the music ran out. */
  message: string;
  queue: QueueEntry[];
  index: number;
  context: PlayContext | null;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  /** Keep adding similar songs after this one. */
  moreLikeThis: boolean;
}
/** Exported as `player` by src/player/index.ts, with hooks usePlayer(selector) and usePosition(). */
export interface Player {
  getState(): PlayerState;
  subscribe(fn: () => void): () => void;
  /** Position interpolated from the engine; cheap to call every frame. */
  position(): {positionMs: number; durationMs: number; bufferedMs: number};
  /** 16 values 0..1, bass to treble. */
  levels(): number[];
  play(songs: Song[], o: {context: PlayContext; startIndex?: number; shuffle?: boolean}): void;
  playNext(songs: Song[]): void;
  addToQueue(songs: Song[]): void;
  removeFromQueue(key: string): void;
  jumpTo(key: string): void;
  toggle(): void;
  pause(): void;
  resume(): void;
  next(): void;
  /** Starts the song over when past 3 s. */
  previous(): void;
  seek(positionMs: number): void;
  setShuffle(on: boolean): void;
  setRepeat(mode: PlayerState['repeat']): void;
  setMoreLikeThis(on: boolean): void;
  stop(): void;
}

// ---------- Settings ----------
export type Look = 'familiar' | 'big';
export type RoomLight = 'dim' | 'medium' | 'bright';
export type VisualId =
  | 'cover' | 'fanart' | 'vinyl'
  | 'kaleidoscope' | 'clipmix' | 'melt' | 'projection' | 'liquid' | 'fractal' | 'equalizer';
export interface Settings {
  homeLook: Look | null;
  playerLook: Look | null;
  visual: VisualId;
  light: RoomLight;
  changeVisual: 'never' | 'song' | 'minutes';
  pictures: 'album' | 'artist';
  feel: 'calm' | 'normal' | 'wild';
  crossfadeSec: number;
  /** auto: album gain inside an album, track gain elsewhere. */
  evenVolume: 'off' | 'auto';
  /** Learn from what is played, on this TV only. */
  learn: 'on' | 'off';
}

// ---------- Navigation ----------
export type Route =
  | {name: 'home'}
  | {name: 'artists'}
  | {name: 'albums'; favorite?: boolean; genre?: Genre}
  | {name: 'playlists'}
  | {name: 'genres'}
  | {name: 'songs'; favorite?: boolean; genre?: Genre}
  | {name: 'search'}
  | {name: 'artist'; id: string}
  | {name: 'album'; id: string}
  | {name: 'playlist'; id: string}
  | {name: 'importPlaylist'}
  | {name: 'player'}
  | {name: 'settings'}
  | {name: 'addServer'}
  | {name: 'pickLook'};
/** Exported as `nav` by src/ui/nav.ts, with hook useRoute(). */
export interface Nav {
  push(route: Route): void;
  replace(route: Route): void;
  /** False when already at the first screen. */
  back(): boolean;
  reset(route: Route): void;
}
