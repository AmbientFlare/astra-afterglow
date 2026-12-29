/** What packages/engine exports from src/index.ts. Owned by the lead. */
export interface EngineItem {
  key: string;
  url: string;
  headers?: Record<string, string>;
  codec: string;
  container: string;
  durationMs: number;
  /** Applied with a limiter so boosts never clip. */
  gainDb: number;
  /** How this song joins the one before it when it starts by itself. */
  join: 'gapless' | 'crossfade';
}
export interface EngineStatus {
  /** stuck: the stick's sound system stopped answering. The engine tries again for ten minutes; often only a restart helps. */
  state: 'idle' | 'loading' | 'playing' | 'paused' | 'reconnecting' | 'stuck' | 'ended' | 'error';
  /** Key of the song being heard now. */
  key: string;
  positionMs: number;
  durationMs: number;
  bufferedMs: number;
  /** Keys that could not be played since the last load, with why. */
  failed: Array<{key: string; error: string}>;
  error: string;
  underruns: number;
}
/** For Stats for Nerds and telemetry. Memory is a few seconds old. */
export interface EngineStats {
  state: string;
  codec: string;
  decoder: string;
  sampleRate: number;
  channels: number;
  /** Average over the whole file. */
  bitrateKbps: number;
  bufferedMs: number;
  underruns: number;
  writeErrors: number;
  /** How often the sound output was opened. */
  opens: number;
  longestGapMs: number;
  focus: string;
  netErrors: number;
  engineMb: number;
  rssMb: number;
  pssMb: number;
  swapMb: number;
  /** What the device has left for apps. */
  availMb: number;
  /** Parts of the app's memory: C++ in use, C++ given back but kept, shared buffers. */
  heapMb: number;
  heapFreeMb: number;
  sharedMb: number;
  threads: number;
  /** 100 is one core. */
  cpuPercent: number;
  /** Times the beats stopped for more than 2 s. */
  jsStalls: number;
  longestStallMs: number;
  /** The last command and how long it took. */
  lastCall: string;
}
/** Every call returns at once. Sound keeps going while JS sleeps. */
export interface Engine {
  load(items: EngineItem[], index: number, positionMs: number, play: boolean): void;
  /** Swap the list without touching the song that is playing, matched by key. */
  update(items: EngineItem[]): void;
  play(): void;
  pause(): void;
  stop(): void;
  seek(positionMs: number): void;
  jump(key: string): void;
  setOptions(o: {crossfadeMs: number; repeat: 'off' | 'all' | 'one'}): void;
  status(): EngineStatus;
  levels(): number[];
  canPlay(codec: string, container: string, channels?: number): boolean;
  /** Keeps Vega from idling or closing the app. */
  keepAwake(on: boolean): void;
  /** Free text for a bug report; no addresses or tokens. */
  diagnostics(): string;
  /** One breadcrumb line in the engine's log, which survives a killed app. */
  mark(text: string): void;
  /** Every 500 ms; the engine logs it when these stop. */
  beat(): void;
  /** Suspend JS stall detection until the next foreground beat. */
  pauseBeats(): void;
  stats(): EngineStats;
  /** The end (at most 16 KB) of the log of the run before this one. */
  previousRun(): {clean: boolean; text: string} | null;
  /** This run ends on purpose. Beats that go on for 3 s or more take it back. */
  cleanExit(): void;
}
/** Props of <Visual> exported by packages/visuals. */
export interface VisualProps {
  visual: string;
  /** http(s) picture addresses or /pkg/assets paths. */
  images: string[];
  levels: number[];
  light: 'dim' | 'medium' | 'bright';
  feel: 'calm' | 'normal' | 'wild';
  paused: boolean;
  onError?: (message: string) => void;
  /** Native reads the levels itself now, so `levels` need not be kept up to date. */
  onOwnLevels?: () => void;
  /** Native draws per second over the latest reporting interval. */
  onFrameRate?: (fps: number) => void;
}
