import type {Player} from '../shared';

/**
 * Whether a waiting song can go to that place. The playing song and those
 * before it stay where they are.
 */
export function canMove(player: Pick<Player, 'getState'>, key: string, to: number): boolean {
  const {queue, index} = player.getState();
  const at = queue.findIndex((entry) => entry.key === key);
  return at > index && to > index && to < queue.length && to !== at;
}

/**
 * The shared player cannot reorder its queue, so songs are taken out and put
 * back in the new order: those up to the last changed place, or those from the
 * first one on, whichever are fewer. The playing song is never touched.
 */
export function moveInQueue(player: Player, key: string, to: number): void {
  if (!canMove(player, key, to)) return;
  const {queue, index} = player.getState();
  const at = queue.findIndex((entry) => entry.key === key);
  const order = queue.slice();
  order.splice(to, 0, ...order.splice(at, 1));
  const first = Math.min(at, to);
  const end = Math.max(at, to) + 1;
  const fromFront = end - index - 1 < queue.length - first;
  const [a, b] = fromFront ? [index + 1, end] : [first, queue.length];
  for (const entry of queue.slice(a, b)) player.removeFromQueue(entry.key);
  const songs = order.slice(a, b).map((entry) => entry.song);
  if (fromFront) player.playNext(songs);
  else player.addToQueue(songs);
}
