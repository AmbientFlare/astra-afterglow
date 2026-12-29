// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import type {EngineItem} from '../src/shared';
import type {Deck} from '../src/sound/deck';
import type {SongFile, SongFiles} from '../src/sound/files';
import {createWebEngine, GIVE_UP_MS, RETRY_MS, SLOW_MS} from '../src/sound/webEngine';

class FakeDeck implements Deck {
  address = '';
  at = 0;
  length = 60_000;
  on = false;
  heard = 0;
  hasSound = true;
  onEnd = (): void => undefined;
  onFail = (): void => undefined;
  open(src: string, startMs: number): void {
    this.address = src;
    this.at = startMs;
    this.on = false;
  }
  async play(): Promise<void> {
    this.on = true;
  }
  pause(): void {
    this.on = false;
  }
  close(): void {
    this.address = '';
    this.on = false;
  }
  src = (): string => this.address;
  seek(ms: number): boolean {
    this.at = ms;
    return true;
  }
  positionMs = (): number => this.at;
  durationMs = (): number => this.length;
  bufferedMs = (): number => this.length;
  ready = (): boolean => this.hasSound;
  level(): void {}
  loud(to: number): void {
    this.heard = to;
  }
  keepPitch(): void {}
  gate(): void {}
  speed(): void {}
  fade(_from: number, to: number): void {
    this.heard = to;
  }
}

const song = (key: string, more: Partial<EngineItem> = {}): EngineItem =>
  ({key, url: `http://music.test/${key}`, durationMs: 60_000, codec: 'mp3', container: 'mp3', gainDb: 0, join: 'crossfade', ...more}) as EngineItem;

let decks: [FakeDeck, FakeDeck];
let here: Map<string, SongFile>;
let engine: ReturnType<typeof createWebEngine>;
let wanted: string[];

beforeEach(() => {
  vi.useFakeTimers();
  decks = [new FakeDeck(), new FakeDeck()];
  here = new Map();
  wanted = [];
  const files: SongFiles = {
    want: (songs) => {
      wanted = songs.map((one) => one.url);
    },
    look: (url) => here.get(url),
  };
  engine = createWebEngine({
    output: {decks, setVolume: () => undefined, wake: () => undefined, hear: () => undefined},
    files,
    canPlay: (codec) => codec !== 'wma',
    now: () => Date.now(),
  });
});
afterEach(() => vi.useRealTimers());

const arrive = (key: string): void => {
  here.set(`http://music.test/${key}`, {src: `blob:${key}`, error: '', trouble: false});
};
const sounding = (): string[] => decks.filter((one) => one.on).map((one) => one.address);

test('starts at once from the server, at the asked place', () => {
  engine.load([song('a'), song('b')], 0, 5000, true);
  expect(sounding()).toEqual(['http://music.test/a']);
  expect(engine.status()).toMatchObject({key: 'a', state: 'playing', positionMs: 5000});
});

test('mixes the next song in, then lets the old one go', () => {
  arrive('b');
  engine.load([song('a'), song('b')], 0, 0, true);
  engine.setOptions({crossfadeMs: 4000, repeat: 'off'});
  decks[0].at = 57_000;
  vi.advanceTimersByTime(100);
  expect(sounding()).toEqual(['http://music.test/a', 'blob:b']);
  expect(engine.status().key).toBe('b');
  vi.advanceTimersByTime(4100);
  expect(sounding()).toEqual(['blob:b']);
});

test('without mixing, the next song starts when the last one ends', () => {
  arrive('b');
  engine.load([song('a'), song('b')], 0, 0, true);
  decks[0].at = 59_000;
  vi.advanceTimersByTime(100);
  expect(engine.status().key).toBe('a');
  decks[0].at = 60_000;
  decks[0].onEnd();
  expect(engine.status().key).toBe('b');
  expect(sounding()).toEqual(['blob:b']);
});

test('the end of the list ends, and repeat goes round', () => {
  engine.load([song('a')], 0, 0, true);
  decks[0].at = 60_000;
  decks[0].onEnd();
  expect(engine.status().state).toBe('ended');
  engine.setOptions({crossfadeMs: 0, repeat: 'all'});
  engine.play();
  decks[0].at = 60_000;
  decks[0].onEnd();
  expect(engine.status()).toMatchObject({state: 'playing', positionMs: 0});
});

test('when the connection drops it fetches the whole song and carries on from there', () => {
  engine.load([song('a')], 0, 0, true);
  decks[0].at = 20_000;
  decks[0].hasSound = false;
  vi.advanceTimersByTime(SLOW_MS + 100);
  expect(wanted[0]).toBe('http://music.test/a');
  expect(engine.status()).toMatchObject({state: 'reconnecting', positionMs: 20_000});
  arrive('a');
  decks[0].hasSound = true;
  vi.advanceTimersByTime(100);
  expect(sounding()).toEqual(['blob:a']);
  expect(decks[0].at).toBe(20_000);
});

test('skips a song that cannot play or never comes', () => {
  engine.load([song('x', {codec: 'wma'}), song('b')], 0, 0, true);
  expect(engine.status().key).toBe('b');
  expect(engine.status().failed.map((one) => one.key)).toEqual(['x']);

  engine.load([song('saved', {url: 'saved:s/1'}), song('b')], 0, 0, true);
  here.set('saved:s/1', {src: '', error: '', trouble: true});
  vi.advanceTimersByTime(GIVE_UP_MS + 200);
  expect(engine.status().key).toBe('b');
});

test('pause during a mix keeps only the new song', () => {
  arrive('b');
  engine.load([song('a'), song('b')], 0, 0, true);
  engine.setOptions({crossfadeMs: 4000, repeat: 'off'});
  decks[0].at = 57_000;
  vi.advanceTimersByTime(100);
  engine.pause();
  expect(sounding()).toEqual([]);
  engine.play();
  expect(sounding()).toEqual(['blob:b']);
  expect(decks[1].heard).toBe(1);
});

const outage = (): void => {
  engine.load([song('x', {url: 'saved:s/x'}), song('y', {url: 'saved:s/y'})], 0, 0, true);
  for (const key of ['x', 'y']) here.set(`saved:s/${key}`, {src: '', error: 'The server is not answering.', trouble: true});
  vi.advanceTimersByTime(200);
  expect(engine.status().state).toBe('error');
  for (const key of ['x', 'y']) here.set(`saved:s/${key}`, {src: `blob:${key}`, error: '', trouble: false});
};

test('after an outage the music comes back by itself, at the first song that was lost', () => {
  outage();
  vi.advanceTimersByTime(RETRY_MS + 200);
  expect(engine.status()).toMatchObject({key: 'x', state: 'playing', failed: []});
});

test('after an outage Play works at once', () => {
  outage();
  engine.play();
  expect(engine.status()).toMatchObject({key: 'x', state: 'playing'});
});

test('a paused player does not start by itself after an outage', () => {
  outage();
  engine.pause();
  vi.advanceTimersByTime(RETRY_MS * 3);
  expect(sounding()).toEqual([]);
});
