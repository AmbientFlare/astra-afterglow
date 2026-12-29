import workletUrl from './platterWorklet?worker&url';

/** What the sound thread is told. Places are in samples of the song. */
export interface ToPlatter {
  id: number;
  load?: {parts: Int16Array[]; rate: number};
  play?: boolean;
  seek?: number;
  rate?: number;
  keep?: boolean;
  tone?: number;
  loop?: {from: number; to: number} | null;
  hand?: 'grab' | 'drop';
  move?: number;
}

/** A deck that somebody plays by hand. Places are in ms of the song. */
export interface Platter {
  /** False when this song cannot be put on it. */
  load(src: string): Promise<boolean>;
  unload(): void;
  play(): void;
  pause(): void;
  running(): boolean;
  seek(ms: number): void;
  positionMs(): number;
  /** 0 when it is empty. */
  durationMs(): number;
  speed(rate: number): void;
  keepPitch(on: boolean): void;
  /** Moves all notes up or down by this many half steps. The speed stays. */
  shift(halfSteps: number): void;
  loop(part: {fromMs: number; toMs: number} | null): void;
  /** While it is held, the song goes where the hand goes. */
  grab(): void;
  move(ms: number): void;
  drop(): void;
  onEnd: () => void;
}

/** Takes the two sides of an uncompressed song apart. null when it is something else. */
export function fromWav(bytes: ArrayBuffer): {parts: Int16Array[]; rate: number} | null {
  if (bytes.byteLength < 46) return null;
  const head = new DataView(bytes);
  if (head.getUint32(0) !== 0x52494646 || head.getUint16(34, true) !== 16) return null;
  const count = head.getUint16(22, true);
  const body = new Int16Array(bytes, 44, Math.floor((bytes.byteLength - 44) / 2));
  const length = Math.floor(body.length / count);
  const parts = Array.from({length: count}, (_, c) => {
    const part = new Int16Array(length);
    for (let i = 0; i < length; i++) part[i] = body[i * count + c];
    return part;
  });
  return {parts, rate: head.getUint32(24, true)};
}

let ready: WeakMap<AudioContext, Promise<void>> | null = null;

export function createPlatter(ac: AudioContext, out: AudioNode): Platter {
  let node: AudioWorkletNode | null = null;
  let songRate = 44_100;
  let length = 0;
  let id = 0;
  let turn = 0;
  let [rate, playing, held, keep] = [1, false, false, false];
  let part: {fromMs: number; toMs: number} | null = null;
  let place = {ms: 0, at: 0};

  const here = (): number => {
    if (!playing || held) return place.ms;
    const ms = place.ms + Math.max(0, ac.currentTime - place.at) * 1000 * rate;
    if (part !== null && ms >= part.toMs && place.ms < part.toMs) return part.fromMs + ((ms - part.fromMs) % (part.toMs - part.fromMs));
    return Math.min(ms, length);
  };
  const tell = (m: Omit<ToPlatter, 'id'>, move: Transferable[] = []): void => {
    node?.port.postMessage({id: ++id, ...m}, move);
  };
  const settle = (): void => {
    place = {ms: here(), at: ac.currentTime};
  };
  const inSong = (ms: number): number => (ms / 1000) * songRate;

  const open = async (): Promise<void> => {
    ready ??= new WeakMap();
    if (!ready.has(ac)) ready.set(ac, ac.audioWorklet.addModule(workletUrl));
    await ready.get(ac);
    if (node !== null) return;
    node = new AudioWorkletNode(ac, 'platter', {numberOfInputs: 0, outputChannelCount: [2]});
    node.connect(out);
    node.port.onmessage = ({data}: MessageEvent<{id: number; pos: number; at: number; ended: boolean}>) => {
      // Sent before it knew what it was told last.
      if (data.id !== id) return;
      place = {ms: (data.pos / songRate) * 1000, at: data.at};
      if (!data.ended) return;
      playing = false;
      one.onEnd();
    };
  };

  const one: Platter = {
    async load(src) {
      const mine = ++turn;
      try {
        const [song] = await Promise.all([fetch(src).then((r) => r.arrayBuffer()).then(fromWav), open()]);
        if (mine !== turn || song === null) return false;
        songRate = song.rate;
        length = (song.parts[0].length / song.rate) * 1000;
        [playing, held, part, rate] = [false, false, null, 1];
        place = {ms: 0, at: ac.currentTime};
        tell({load: song, rate: 1, keep}, song.parts.map((p) => p.buffer as ArrayBuffer));
        return true;
      } catch {
        return false;
      }
    },
    unload() {
      turn++;
      length = 0;
      [playing, held, part] = [false, false, null];
      place = {ms: 0, at: 0};
      tell({play: false});
      // Once it has faded, the memory is given back.
      const mine = turn;
      setTimeout(() => mine === turn && tell({load: {parts: [], rate: songRate}}), 60);
    },
    play() {
      if (length === 0) return;
      settle();
      playing = true;
      tell({play: true});
    },
    pause() {
      settle();
      playing = false;
      tell({play: false});
    },
    running: () => playing,
    seek(ms) {
      const to = Math.max(0, Math.min(length, ms));
      if (part !== null && (to < part.fromMs || to >= part.toMs)) part = null;
      place = {ms: to, at: ac.currentTime};
      tell({seek: inSong(to)});
    },
    positionMs: here,
    durationMs: () => length,
    speed(to) {
      if (to === rate) return;
      settle();
      rate = to;
      tell({rate: to});
    },
    keepPitch(on) {
      if (on === keep) return;
      keep = on;
      tell({keep: on});
    },
    shift: (halfSteps) => tell({tone: 2 ** (halfSteps / 12)}),
    loop(to) {
      settle();
      part = to;
      if (to !== null && playing && place.ms >= to.toMs) place.ms = to.fromMs + ((place.ms - to.fromMs) % (to.toMs - to.fromMs));
      tell({loop: to && {from: Math.round(inSong(to.fromMs)), to: Math.round(inSong(to.toMs))}});
    },
    grab() {
      settle();
      held = true;
      tell({hand: 'grab'});
    },
    move: (ms) => tell({move: inSong(ms)}),
    drop() {
      held = false;
      place = {...place, at: ac.currentTime};
      tell({hand: 'drop'});
    },
    onEnd: () => undefined,
  };
  return one;
}
