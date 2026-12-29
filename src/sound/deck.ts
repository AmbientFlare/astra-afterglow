/** One of the two players. While songs mix, both sound at once. */
export interface Deck {
  open(src: string, startMs: number): void;
  /** Rejects when the browser wants a click first. */
  play(): Promise<void>;
  pause(): void;
  close(): void;
  src(): string;
  /** False when this spot cannot be reached yet. */
  seek(ms: number): boolean;
  positionMs(): number;
  /** 0 when not known. */
  durationMs(): number;
  bufferedMs(): number;
  /** Has sound to play right now. */
  ready(): boolean;
  level(gain: number): void;
  fade(from: number, to: number, ms: number): void;
  /** 1 is the song's own speed. The pitch moves with it, as on a turntable. */
  speed(rate: number): void;
  /** Glides to this loudness at once: for a fader in somebody's hand. */
  loud(to: number): void;
  /** Changes the speed without the pitch. Beats get less exact. */
  keepPitch(on: boolean): void;
  /** Shut, nobody hears this player, however loud its deck is. */
  gate(open: boolean): void;
  onEnd: () => void;
  onFail: () => void;
}

const STEPS = 64;

/** Two songs mixed on this curve keep the same loudness together. */
export function fadeCurve(from: number, to: number): Float32Array<ArrayBuffer> {
  return Float32Array.from({length: STEPS}, (_, i) => {
    const at = i / (STEPS - 1);
    return Math.sqrt(from * from * (1 - at) + to * to * at);
  });
}

/** What sits between the song and its fader: a switch that loops use, and the tone knobs. */
export interface Inserts {
  music: AudioNode;
  level: GainNode;
  strip: {input: AudioNode; output: AudioNode};
}

export function createDeck(ac: AudioContext, out: AudioNode, {music, level, strip}: Inserts, el: HTMLAudioElement = new Audio()): Deck {
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  // Keeping the pitch would shift single beats by up to 40 ms, and the songs would stumble over each other.
  el.preservesPitch = false;
  const fader = ac.createGain();
  const gate = ac.createGain();
  ac.createMediaElementSource(el).connect(gate).connect(music).connect(level).connect(strip.input);
  strip.output.connect(fader).connect(out);
  let src = '';
  /** Where to start, until the browser knows the song well enough to go there. */
  let waiting = 0;

  const deck: Deck = {
    open(next, startMs) {
      src = next;
      waiting = startMs;
      el.src = next;
      el.load();
      el.playbackRate = 1;
    },
    play: () => el.play(),
    pause: () => el.pause(),
    close() {
      if (src === '') return;
      src = '';
      waiting = 0;
      el.pause();
      el.removeAttribute('src');
      el.load();
    },
    src: () => src,
    seek(ms) {
      if (el.readyState === 0) {
        waiting = ms;
        return true;
      }
      const {seekable} = el;
      const end = seekable.length > 0 ? seekable.end(seekable.length - 1) * 1000 : 0;
      if (end + 500 < ms) return false;
      el.currentTime = ms / 1000;
      return true;
    },
    positionMs: () => waiting || el.currentTime * 1000,
    durationMs: () => (Number.isFinite(el.duration) ? el.duration * 1000 : 0),
    bufferedMs() {
      const {buffered, currentTime} = el;
      for (let i = 0; i < buffered.length; i++) {
        if (buffered.start(i) <= currentTime + 0.1 && buffered.end(i) >= currentTime) return buffered.end(i) * 1000;
      }
      return currentTime * 1000;
    },
    ready: () => el.readyState >= 3 || el.ended || (el.readyState === 2 && el.duration - el.currentTime < 0.5),
    level(gain) {
      level.gain.value = gain;
    },
    fade(from, to, ms) {
      fader.gain.cancelScheduledValues(0);
      if (ms <= 0) fader.gain.setValueAtTime(to, ac.currentTime);
      else fader.gain.setValueCurveAtTime(fadeCurve(from, to), ac.currentTime, ms / 1000);
    },
    speed(rate) {
      el.playbackRate = rate;
    },
    loud: (to) => void fader.gain.setTargetAtTime(to, ac.currentTime, 0.012),
    keepPitch(on) {
      el.preservesPitch = on;
    },
    gate: (open) => void gate.gain.setTargetAtTime(open ? 1 : 0, ac.currentTime, 0.003),
    onEnd: () => undefined,
    onFail: () => undefined,
  };
  el.addEventListener('loadedmetadata', () => {
    const to = waiting;
    waiting = 0;
    if (to > 0 && !deck.seek(to)) {
      waiting = to;
      deck.onFail();
    }
  });
  el.addEventListener('ended', () => deck.onEnd());
  el.addEventListener('error', () => {
    if (src !== '') deck.onFail();
  });
  return deck;
}
