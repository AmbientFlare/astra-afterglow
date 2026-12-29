import type {MusicServer, Player} from '../shared';

/** While the music is stopped by a lost server, it is asked this often whether it is back. */
export const ASK_MS = 5000;

/** Starts the music again after an outage so long that the player gave up. */
export function comeBack(d: {player: Player; server(): MusicServer | null}): void {
  const {player} = d;
  let timer: ReturnType<typeof setInterval> | null = null;
  /** The server was really gone, so the songs are not to blame. */
  let wasGone = false;
  let tried = false;
  let asking = false;

  // A refused sign-in needs a person.
  const lost = (): boolean => {
    const {phase, message} = player.getState();
    return phase === 'error' && !/Sign in/.test(message ?? '');
  };

  const ask = async (): Promise<void> => {
    const server = d.server();
    if (asking || server === null || (tried && !wasGone)) {
      if (tried && !wasGone) stop();
      return;
    }
    asking = true;
    try {
      await server.songs({offset: 0, limit: 1});
      if (lost() && d.server() === server) {
        tried = true;
        wasGone = false;
        player.resume();
      }
    } catch {
      wasGone = true;
    } finally {
      asking = false;
    }
  };

  const stop = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  player.subscribe(() => {
    if (lost()) {
      timer ??= setInterval(() => void ask(), ASK_MS);
      return;
    }
    stop();
    const {phase} = player.getState();
    if (phase === 'playing' || phase === 'paused' || phase === 'idle') {
      tried = false;
      wasGone = false;
    }
  });
}
