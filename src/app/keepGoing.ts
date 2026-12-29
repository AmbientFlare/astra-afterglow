import type {MusicServer, Player, Song} from '../shared';
import type {Discovery} from './discover';
import {createFinder, type Feel, type Pick} from './endless';

/** How long before it has to come in a song joins the queue. The less time is left, the less choosy. */
export const AHEAD_MS: Record<Pick['how'], number> = {best: 40_000, good: 30_000, any: 12_000};
const LOOK_MS = 500;
/** Close to the end, a search that only just began still gets this long. */
const PATIENCE_MS = 3000;
/** Without a best song, the server is asked again this often. */
const AGAIN_MS = 10_000;
const RANK = {any: 0, good: 1, best: 2};

/** The same server, but the player never gets a batch of similar songs: `keepGoing` adds them one by one. */
export function oneByOne(server: MusicServer): MusicServer {
  return {...server, similar: () => new Promise<Song[]>(() => undefined)};
}

/** While the last song plays, finds one song to follow it, and queues it shortly before it is needed. */
export function keepGoing(d: {
  player: Player;
  /** The server in view, asked directly. */
  server(): MusicServer | null;
  saved(server: MusicServer): Promise<Song[]>;
  feel?: (song: Song, server: MusicServer) => Promise<Feel | null>;
  discovery?: Discovery;
  /** The time until the next song has to come in. */
  leftMs(): number;
  /** `after` is the song it was picked to follow. */
  add(song: Song, after: Song): void;
}): void {
  const {player} = d;
  let asked: MusicServer | null = null;
  let finder: ReturnType<typeof createFinder> | null = null;
  /** The queue entry the search is for. */
  let after = '';
  let since = 0;
  let search = new AbortController();
  let searching = false;
  let searchedAt = 0;
  let pick: Pick | null = null;

  const forget = (): void => {
    search.abort();
    after = '';
    pick = null;
    searching = false;
  };

  const look = (queue: Song[]): void => {
    if (finder === null) return;
    search.abort();
    search = new AbortController();
    const {signal} = search;
    searching = true;
    searchedAt = Date.now();
    const done = (): void => {
      if (!signal.aborted) searching = false;
    };
    const found = (next: Pick): void => {
      if (signal.aborted || (pick !== null && RANK[next.how] < RANK[pick.how])) return;
      pick = next;
      check();
    };
    finder.find(queue, found, signal).then(done, done);
  };

  const check = (): void => {
    const server = d.server();
    if (server !== asked) {
      forget();
      asked = server;
      const {feel, discovery} = d;
      if (server) discovery?.open(server);
      finder =
        server && createFinder({
          server,
          saved: () => d.saved(server),
          feel: feel && ((song) => feel(song, server)),
          discovery,
        });
    }
    const {queue, index, moreLikeThis, repeat, phase} = player.getState();
    const last = queue[queue.length - 1];
    if (finder === null || !moreLikeThis || repeat !== 'off' || last === undefined || index !== queue.length - 1) {
      return forget();
    }
    // A paused song needs nothing yet.
    if (phase !== 'playing' && phase !== 'loading' && phase !== 'reconnecting') return;
    if (after !== last.key) {
      forget();
      after = last.key;
      since = Date.now();
      look(queue.map((entry) => entry.song));
    } else if (!searching && pick?.how !== 'best' && Date.now() - searchedAt > AGAIN_MS) {
      look(queue.map((entry) => entry.song));
    }
    if (pick === null || d.leftMs() > AHEAD_MS[pick.how]) return;
    if (pick.how === 'any' && searching && Date.now() - since < PATIENCE_MS) return;
    const {song} = pick;
    forget();
    finder.used(song);
    d.add(song, last.song);
    d.discovery?.took(song);
  };

  player.subscribe(() => queueMicrotask(check));
  setInterval(check, LOOK_MS);
}
