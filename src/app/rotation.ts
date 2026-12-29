import {VISUALS, type AppSettings} from '../contracts';
import type {VisualId} from '../shared';

/** The visuals that take turns, in key order. There is always at least one. */
export function rotationOf(settings: Pick<AppSettings, 'rotation'>): VisualId[] {
  const {rotation} = settings;
  const inIt = VISUALS.map((one) => one.id).filter((id) => Array.isArray(rotation) && rotation.includes(id));
  // The plain cover is not something to land on by surprise, unless the person adds it.
  return inIt.length > 0 ? inIt : VISUALS.map((one) => one.id).filter((id) => id !== 'cover');
}

/** The next one that is in the rotation, also when the one showing now is not. */
export function stepInRotation(rotation: VisualId[], now: VisualId, dir: number): VisualId {
  const at = VISUALS.findIndex((one) => one.id === now);
  for (let i = 1; i <= VISUALS.length; i++) {
    const {id} = VISUALS[(((at + dir * i) % VISUALS.length) + VISUALS.length) % VISUALS.length];
    if (rotation.includes(id)) return id;
  }
  return now;
}
