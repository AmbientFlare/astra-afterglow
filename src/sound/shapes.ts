import {LOOK_RATE, type SongShape} from './shape';
import type {Ask} from './askWorker';

export interface Studied {
  shape: SongShape;
  /** The song without compression, for landing exactly on a beat. '' when it is too long for that. */
  exact: string;
}

/** Knows where the beats of songs are, once they have been looked at. */
export interface Shapes {
  /** undefined while not known yet, null when it cannot be told. `src` is where the whole song can be read. */
  look(url: string, src: string): SongShape | null | undefined;
  /** Where the song can be played from with exact jumps, or ''. */
  exact(url: string): string;
  /** Lets go of every song but these, and of none that a player still uses. */
  keep(urls: string[], used: string[]): void;
}

/** Uncompressed songs are big. */
const EXACT_S = 10 * 60;
const EXACT_RATE = 44_100;

/** Remembers shapes between visits. */
export interface SavedShapes {
  get(url: string): Promise<SongShape | undefined>;
  put(url: string, shape: SongShape): Promise<void>;
}

export function createShapes(
  study: (src: string, known?: SongShape) => Promise<Studied>,
  saved?: SavedShapes,
): Shapes {
  const known = new Map<string, Studied | null>();
  let busy = false;
  return {
    look(url, src) {
      const found = known.get(url);
      // One at a time: a whole song takes a lot of memory for a moment.
      if (found !== undefined || src === '' || busy) return found && found.shape;
      busy = true;
      const work = async (): Promise<Studied> => {
        const old = saved && (await saved.get(url).catch(() => undefined));
        if (old !== undefined) known.set(url, {shape: old, exact: ''});
        const one = await study(src, old);
        // Not being able to remember it is no reason to stop.
        if (old === undefined) void saved?.put(url, one.shape).catch(() => undefined);
        return one;
      };
      work()
        .catch(() => known.get(url) ?? null)
        .then((one) => {
          busy = false;
          known.set(url, one);
        });
      return undefined;
    },
    exact: (url) => known.get(url)?.exact ?? '',
    keep(urls, used) {
      for (const [url, one] of known) {
        const exact = one?.exact ?? '';
        if (urls.includes(url) || (exact !== '' && used.includes(exact))) continue;
        if (exact !== '') URL.revokeObjectURL(exact);
        known.delete(url);
      }
    },
  };
}

/** The sound itself, not a copy: it is handed to the other thread. */
const channelsOf = (heard: AudioBuffer): Float32Array<ArrayBuffer>[] =>
  Array.from({length: heard.numberOfChannels}, (_, c) => heard.getChannelData(c));

/** Reads the song with the browser's own decoder, then finds the beats on another thread. */
export function browserStudy(ask: Ask): (src: string, known?: SongShape) => Promise<Studied> {
  const exactOf = async (bytes: ArrayBuffer): Promise<string> => {
    const channels = channelsOf(await new OfflineAudioContext(2, 1, EXACT_RATE).decodeAudioData(bytes));
    if (channels.length > 2) return '';
    return URL.createObjectURL((await ask((id) => ({id, channels, rate: EXACT_RATE}), channels.map((one) => one.buffer))) as Blob);
  };
  return async (src, known) => {
    const bytes = await (await fetch(src)).arrayBuffer();
    if (known !== undefined) {
      return {shape: known, exact: known.endMs > EXACT_S * 1000 ? '' : await exactOf(bytes).catch(() => '')};
    }
    // Decoding empties what it is given, hence the copy.
    const heard = await new OfflineAudioContext(1, 1, LOOK_RATE).decodeAudioData(bytes.slice(0));
    const {duration} = heard;
    const sound = channelsOf(heard);
    const shape = (await ask((id) => ({id, sound}), sound.map((one) => one.buffer))) as SongShape;
    return {shape, exact: duration > EXACT_S ? '' : await exactOf(bytes).catch(() => '')};
  };
}
