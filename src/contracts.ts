import type {Look, Route, Settings, Song, VisualId} from './shared';

/** Key order of the visuals: key 1 is the first, key 0 is the last. */
export const VISUALS: Array<{id: VisualId; name: string}> = [
  {id: 'kaleidoscope', name: 'Kaleidoscope'},
  {id: 'clipmix', name: 'Clip Mix'},
  {id: 'melt', name: 'Melt'},
  {id: 'projection', name: 'Projection'},
  {id: 'liquid', name: 'Liquid'},
  {id: 'fractal', name: 'Fractal'},
  {id: 'equalizer', name: 'Equalizer'},
  {id: 'fanart', name: 'Fan art'},
  {id: 'cover', name: 'Album cover'},
  {id: 'vinyl', name: 'Vinyl'},
];

// ---------- Commands ----------
export type CommandName =
  | 'visualPrev' | 'visualNext' | 'lightUp' | 'lightDown' | 'pickVisual'
  | 'choose' | 'songOptions' | 'visualOptions' | 'back'
  | 'toggle' | 'songPrev' | 'songNext' | 'scrubBack' | 'scrubForward'
  | 'blackout' | 'fullscreen' | 'search' | 'help'
  | 'focusLeft' | 'focusRight' | 'focusUp' | 'focusDown';
export interface Command {
  name: CommandName;
  /** Only for pickVisual: position in VISUALS. */
  index?: number;
}
/** player: the bare player or show window is in front. browse: anything with items to move between. */
export type Mode = 'player' | 'browse';
/** What a key, controller button or remote button means before we know tap or hold. */
export type Button =
  | 'left' | 'right' | 'up' | 'down' | 'ok' | 'menu' | 'back'
  | 'playPause' | 'prev' | 'next' | 'blackout' | 'fullscreen';

// ---------- Settings ----------
/** The four sliders, 0..1: Liquid, Effects, Color, Speed. */
export type Knobs = [number, number, number, number];
export interface SavedLook {
  id: string;
  name: string;
  base: VisualId;
  knobs: Knobs;
}
export interface Folder {
  id: string;
  name: string;
}
/** Pictures picked for one song. */
export interface SongPictures {
  /** `${serverId}/${songId}` */
  key: string;
  title: string;
  artist: string;
  /** 'folder:<id>' or 'file:<id>', one or several. Read it through choicesOf. */
  show: string | string[];
}
export type QueueEnd = 'repeat' | 'similar' | 'stop';
/** `learn` is for the TV's own suggestions, which are not here. */
export type Discover = 'familiar' | 'mix' | 'adventurous';
/** One pad on the DJ page. */
export interface DjPad {
  name: string;
  color: string;
  /** A sound from MADE, or the id of an own file. */
  sound: string;
  /** 0..1 */
  volume: number;
  play: 'once' | 'repeat';
  /** Waits for the next beat of the song. */
  onBeat: boolean;
}
/** The equalizer: ten bands and the level before them, in dB. */
export interface Equal {
  on: boolean;
  bands: number[];
  preamp: number;
}
/** Things a DJ does that the visuals can answer to, and how. */
export type LinkFrom = 'pad' | 'drop' | 'loop' | 'mix';
export type Link = 'none' | 'push' | 'next';
export interface AppSettings extends Omit<Settings, 'learn'> {
  homeLook: Look;
  playerLook: Look;
  /** 0..1 */
  volume: number;
  /** '' is the computer's normal output. */
  outputId: string;
  whenQueueEnds: QueueEnd;
  /** 'auto' fits each mix to the two songs, 'set' always takes crossfadeSec, 'whole' plays every song to its end. */
  mixStyle: 'auto' | 'set' | 'whole';
  /** The music mixes itself. Off, somebody else does. */
  autoDj: boolean;
  /** Where the headphones are: '' for none, 'deck' for outputs 3 and 4 of the speakers, or a device. */
  phonesId: string;
  /** DJ decks on a cable may be used. */
  midi: boolean;
  /** Learned buttons of DJ decks, by the name of the deck: which message is which control. */
  midiLearned: Record<string, Record<string, string>>;
  /** How often a song that is added by itself is by someone new. */
  discover: Discover;
  looks: SavedLook[];
  /** Id of the saved look in use, or '' for a built-in visual. */
  lookId: string;
  clipNoticeSeen: boolean;
  /** The visuals that take turns. Read it through rotationOf. */
  rotation: VisualId[];
  /** Where each visual's sliders stand; missing means the middle. */
  tweaks: Partial<Record<VisualId, Knobs>>;
  folders: Folder[];
  /** What the visuals show: 'all' own pictures, 'covers', or 'folder:<id>'. */
  picturesFrom: string;
  songPictures: SongPictures[];
  /** Asks LRCLIB for lyrics the server does not have. */
  findLyrics: boolean;
  /** Read it through padsOf. */
  pads: Array<Partial<DjPad>>;
  /** Read it through equalOf. */
  equal: Equal;
  loopBeats: number;
  /** How much of a song the Grab button takes. */
  grabBeats: number;
  /** Simple mixes by itself, advanced also shows the two decks. */
  djLevel: 'simple' | 'advanced';
  /** How strong each effect is, 0..1. Missing means the middle. */
  amounts: Partial<Record<string, number>>;
  /** The time between two echoes, in beats. */
  echoBeats: number;
  /** Changing the speed leaves the pitch alone. */
  keepPitch: boolean;
  /** Read it through linksOf. */
  links: Partial<Record<LinkFrom, Link>>;
  /** The person's own keys, by DJ action. Read it through keysOf. */
  keys: Record<string, string>;
}

// ---------- Files kept on this computer ----------
export type FileKind = 'image' | 'gif' | 'webp' | 'video' | 'audio';
export interface OwnFile {
  id: string;
  name: string;
  kind: FileKind;
  blob: Blob;
  /** Id of its folder. Missing or '' is no folder. */
  folder?: string;
  addedAt: number;
}
export interface SavedPlaylist {
  /** `${serverId}/${playlistId}` */
  id: string;
  serverId: string;
  name: string;
  songs: Song[];
  failed: Array<{title: string; reason: string}>;
  savedAt: number;
}

// ---------- Between the two windows ----------
export interface ShowState {
  visual: VisualId;
  knobs: Knobs;
  light: Settings['light'];
  feel: Settings['feel'];
  black: boolean;
  playing: boolean;
  /** Addresses or own-file ids the visual may use. */
  pictures: string[];
  /** The song's cover, and a wide picture of the artist. */
  cover?: string;
  fan?: string;
}
export type LinkMessage =
  | {type: 'hello'}
  | {type: 'state'; state: ShowState}
  | {type: 'command'; command: Command}
  | {type: 'problem'; message: string}
  | {type: 'bye'};

// ---------- Screens ----------
export type AppRoute = Route | {name: 'event'} | {name: 'tags'};
export type Menu = null | 'song' | 'visual' | 'help' | 'queue' | 'songPictures' | 'addToPlaylist';

/** The parts of the DJ page under the deck. */
export type DjTab = 'music' | 'perform' | 'visuals' | 'pictures' | 'ready';
