/** The part of an uncompressed copy that a loop repeats. */
export async function cut(ac: BaseAudioContext, src: string, fromMs: number, lengthMs: number): Promise<AudioBuffer | null> {
  const file = await (await fetch(src)).blob();
  const head = new DataView(await file.slice(0, 44).arrayBuffer());
  if (head.byteLength < 44 || head.getUint16(34, true) !== 16) return null;
  const channels = head.getUint16(22, true);
  const rate = head.getUint32(24, true);
  const first = Math.round((fromMs / 1000) * rate);
  const frames = Math.round((lengthMs / 1000) * rate);
  const at = 44 + first * channels * 2;
  if (first < 0 || frames < 1 || at + frames * channels * 2 > file.size) return null;
  // The end runs over into what comes just before the start. That closes the seam, and leaves the drum on the first beat alone.
  const seam = Math.min(Math.round(rate * 0.004), first, Math.floor(frames / 4));
  const data = new Int16Array(await file.slice(at - seam * channels * 2, at + frames * channels * 2).arrayBuffer());
  const out = ac.createBuffer(channels, frames, rate);
  for (let c = 0; c < channels; c++) {
    const to = out.getChannelData(c);
    const from = (i: number): number => data[(i + seam) * channels + c] / 32768;
    for (let i = 0; i < frames; i++) {
      const over = Math.max(0, (i + 1 - (frames - seam)) / seam) || 0;
      to[i] = over > 0 ? from(i) * (1 - over) + from(i - frames) * over : from(i);
    }
  }
  return out;
}

export interface Looper {
  /** Repeats the part from `at` on. The song itself is not heard meanwhile. */
  start(part: AudioBuffer, at: number, rate: number, offsetS?: number): void;
  /** An earlier moment than last time is fine, a later one is not. */
  stop(at: number): void;
  speed(rate: number, at: number): void;
}

/** The song and the loop are the same sound where they change over, so a straight, short change is not heard. */
const CHANGE_S = 0.003;

/** `music` is the volume of the song, `out` is where the loop goes instead. */
export function createLooper(ac: BaseAudioContext, music: GainNode, out: AudioNode): Looper {
  let running: {from: AudioBufferSourceNode; loud: GainNode; until: number} | null = null;
  const turn = (loud: AudioParam, to: 0 | 1, at: number): void => {
    loud.cancelScheduledValues(at);
    loud.setValueAtTime(1 - to, at);
    loud.linearRampToValueAtTime(to, at + CHANGE_S);
  };
  const end = (at: number): void => {
    if (running === null) return;
    turn(running.loud.gain, 0, at);
    running.from.stop(at + CHANGE_S);
    running.until = at;
  };
  return {
    start(part, at, rate, offsetS = 0) {
      const again = running !== null && running.until > at;
      if (again) end(at);
      const from = ac.createBufferSource();
      const loud = ac.createGain();
      from.buffer = part;
      from.loop = true;
      from.playbackRate.value = rate;
      loud.gain.value = 0;
      from.connect(loud).connect(out);
      from.onended = () => loud.disconnect();
      from.start(at, offsetS);
      turn(loud.gain, 1, at);
      // From one loop straight into another the song stays silent.
      if (!again) turn(music.gain, 0, at);
      running = {from, loud, until: Infinity};
    },
    stop(at) {
      if (running === null || running.until <= at) return;
      end(at);
      turn(music.gain, 1, at);
    },
    speed: (rate, at) => void running?.from.playbackRate.setValueAtTime(rate, at),
  };
}
