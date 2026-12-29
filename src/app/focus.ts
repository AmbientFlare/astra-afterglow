export type Box = {left: number; top: number; width: number; height: number};
export type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * The index in `others` of the box to move to, or -1 to stay put. Only boxes
 * whose centre lies in that direction count; the winner scores lowest on
 * (distance along the direction + 2 × distance across it). The box `from`
 * describes is never its own answer: its centre is not in the direction.
 */
export function pickNext(from: Box, others: Box[], direction: Direction): number {
  const fromX = from.left + from.width / 2;
  const fromY = from.top + from.height / 2;
  let best = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 0; i < others.length; i++) {
    const box = others[i];
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    let along: number;
    let across: number;
    if (direction === 'left') {
      along = fromX - x;
      across = Math.abs(y - fromY);
    } else if (direction === 'right') {
      along = x - fromX;
      across = Math.abs(y - fromY);
    } else if (direction === 'up') {
      along = fromY - y;
      across = Math.abs(x - fromX);
    } else {
      along = y - fromY;
      across = Math.abs(x - fromX);
    }
    if (along <= 0) continue;
    const score = along + 2 * across;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}