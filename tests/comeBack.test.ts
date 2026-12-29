// @vitest-environment node
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {ASK_MS, comeBack} from '../src/app/comeBack';
import type {MusicServer, Player} from '../src/shared';
import {fakeServer} from './fakes';

let phase: string;
let message: string;
let up: boolean;
let tell: () => void;
let play: ReturnType<typeof vi.fn>;
let asked: number;

const OUT = '“A” would not play. Check that your music server is on, then press Play.';
const turn = (next: string, words = ''): void => {
  phase = next;
  message = words;
  tell();
};

beforeEach(() => {
  vi.useFakeTimers();
  [phase, message, up, asked] = ['playing', '', true, 0];
  play = vi.fn(() => turn('playing'));
  const player = {
    getState: () => ({phase, message}),
    subscribe: (fn: () => void) => ((tell = fn), () => undefined),
    resume: play,
  } as unknown as Player;
  const server: MusicServer = {
    ...fakeServer(),
    songs: async () => {
      asked++;
      if (!up) throw new Error('no answer');
      return {items: [], hasMore: false};
    },
  };
  comeBack({player, server: () => server});
});
afterEach(() => vi.useRealTimers());

test('the music goes on by itself once the server is back, however long that took', async () => {
  up = false;
  turn('error', OUT);
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect(play).not.toHaveBeenCalled();
  up = true;
  await vi.advanceTimersByTimeAsync(ASK_MS + 100);
  expect(play).toHaveBeenCalledTimes(1);
});

test('a song that is broken while the server is fine is tried once more, not for ever', async () => {
  play.mockImplementation(() => turn('error', OUT));
  turn('error', OUT);
  await vi.advanceTimersByTimeAsync(ASK_MS * 20);
  expect(play).toHaveBeenCalledTimes(1);
});

test('nothing starts by itself after a stop, or when the sign-in was refused', async () => {
  up = false;
  turn('error', OUT);
  await vi.advanceTimersByTimeAsync(ASK_MS * 2);
  turn('paused');
  up = true;
  await vi.advanceTimersByTimeAsync(ASK_MS * 3);
  turn('error', 'Two songs would not play. Sign in to your server again in Settings, then press Play.');
  const before = asked;
  await vi.advanceTimersByTimeAsync(ASK_MS * 3);
  expect(asked).toBe(before);
  expect(play).not.toHaveBeenCalled();
});
