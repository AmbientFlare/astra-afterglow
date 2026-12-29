import type {Engine, EngineItem, EngineStatus, EngineStats} from '../shared';

/** What a browser cannot tell stays 0. */
export const noStats: EngineStats = {
  state: '',
  codec: '',
  decoder: '',
  sampleRate: 0,
  channels: 0,
  bitrateKbps: 0,
  bufferedMs: 0,
  underruns: 0,
  writeErrors: 0,
  opens: 0,
  longestGapMs: 0,
  focus: '',
  netErrors: 0,
  engineMb: 0,
  rssMb: 0,
  pssMb: 0,
  swapMb: 0,
  availMb: 0,
  heapMb: 0,
  heapFreeMb: 0,
  sharedMb: 0,
  threads: 0,
  cpuPercent: 0,
  jsStalls: 0,
  longestStallMs: 0,
  lastCall: '',
};

/**
 * The silent stand-in for the real engine: same shape, but position is computed
 * from now() instead of a sound device, so it never gets stuck and needs no
 * audio output. Time only moves forward; the clock decides where songs end.
 */
export function createSilentEngine(
  canPlay: Engine['canPlay'],
  now: () => number = () => Date.now(),
): Engine {
  let items: EngineItem[] = [];
  let index = -1;
  let playing = false;
  let ended = false;
  let repeat: 'off' | 'all' | 'one' = 'off';
  // The clock origin: at now = anchorNow, the current song sat at anchorPos.
  let anchorNow = 0;
  let anchorPos = 0;
  let failed: Array<{key: string; error: string}> = [];

  const livePos = (): number =>
    playing && index >= 0 ? anchorPos + (now() - anchorNow) : anchorPos;

  /** Walk the current song forward as far as the clock allows; repeat decides the wrap. */
  const settle = (): void => {
    if (!playing || index < 0) return;
    let pos = anchorPos + (now() - anchorNow);
    let moved = false;
    while (index >= 0 && items[index] !== undefined) {
      const dur = items[index].durationMs;
      if (pos < dur) break;
      moved = true;
      if (repeat === 'one' && dur > 0) {
        pos = pos % dur;
        break;
      }
      if (index === items.length - 1) {
        if (repeat === 'all' && dur > 0) {
          index = 0;
          pos -= dur;
          continue;
        }
        ended = true;
        playing = false;
        pos = dur;
        break;
      }
      index += 1;
      pos -= dur;
    }
    if (moved) {
      anchorNow = now();
      anchorPos = pos;
    }
  };

  const stateOf = (): EngineStatus['state'] => {
    if (index < 0 || items[index] === undefined) return 'idle';
    if (ended) return 'ended';
    return playing ? 'playing' : 'paused';
  };

  return {
    load(next: EngineItem[], at: number, positionMs: number, play: boolean): void {
      items = next.slice();
      index = at;
      playing = play;
      ended = false;
      anchorNow = now();
      anchorPos = positionMs;
      failed = items
        .filter((it) => !canPlay(it.codec, it.container))
        .map((it) => ({key: it.key, error: 'This format cannot be played here.'}));
    },
    update(next: EngineItem[]): void {
      const key = index >= 0 ? items[index]?.key : undefined;
      items = next.slice();
      index = key === undefined ? -1 : items.findIndex((it) => it.key === key);
    },
    play(): void {
      // Keep the live position: re-anchoring alone would jump back to the old one.
      anchorPos = livePos();
      playing = true;
      ended = false;
      anchorNow = now();
    },
    pause(): void {
      if (!playing) return;
      anchorPos = livePos();
      playing = false;
    },
    stop(): void {
      playing = false;
      ended = false;
      anchorPos = 0;
      index = -1;
    },
    seek(positionMs: number): void {
      ended = false;
      anchorNow = now();
      anchorPos = positionMs;
    },
    jump(key: string): void {
      const at = items.findIndex((it) => it.key === key);
      if (at < 0) return;
      index = at;
      ended = false;
      anchorPos = 0;
      anchorNow = now();
    },
    setOptions(o: {crossfadeMs: number; repeat: 'off' | 'all' | 'one'}): void {
      repeat = o.repeat;
    },
    status(): EngineStatus {
      settle();
      const item = index >= 0 ? items[index] : undefined;
      return {
        state: stateOf(),
        key: item?.key ?? '',
        positionMs: item === undefined ? 0 : livePos(),
        durationMs: item?.durationMs ?? 0,
        bufferedMs: item?.durationMs ?? 0,
        failed: failed.slice(),
        error: '',
        underruns: 0,
      };
    },
    levels(): number[] {
      return Array.from({length: 16}, () => 0);
    },
    canPlay,
    keepAwake(_on: boolean): void {},
    diagnostics(): string {
      return 'Silent stand-in engine: position comes from the clock, not a sound device.';
    },
    mark(_text: string): void {},
    beat(): void {},
    pauseBeats(): void {},
    stats: () => ({...noStats, state: stateOf(), decoder: 'silent'}),
    previousRun(): {clean: boolean; text: string} | null {
      return null;
    },
    cleanExit(): void {},
  };
}