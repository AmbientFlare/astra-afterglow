import type {Player, Song} from '../shared';
import type {App} from './app';

export function isPlaying(player: Pick<Player, 'getState'>): boolean {
  return ['playing', 'loading', 'reconnecting'].includes(player.getState().phase);
}

/** `what` is the song's title, or how many songs. */
export function addToQueue(app: App, songs: Song[], what: string): void {
  app.addToQueue(songs);
  app.notify(`${what} ${songs.length === 1 ? 'was' : 'were'} added to the queue.`);
}
