import type {PlayContext, PlayerState, QueueEntry} from '../core/types';
import type {Queue} from './queue';

export interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
export interface SavedQueue extends Queue {
  serverId: string;
  context: PlayContext | null;
  repeat: PlayerState['repeat'];
  moreLikeThis: boolean;
}

const QUEUE = 'player.queue';
const PLACE = 'player.place';
/** Writing tens of thousands of songs would stall the stick, so very long queues keep the part around now. */
export const SAVE_BEHIND = 200;
export const SAVE_AHEAD = 1800;
const QUEUE_DELAY = 1500;
const PLACE_DELAY = 5000;

/** The queue is written only when it changes; the place in it is small and written often. */
export class Saver {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private due = Infinity;
  private dirty = false;
  private from = 0;
  private to = 0;
  private work: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: Storage,
    private readonly read: () => {saved: SavedQueue; positionMs: number} | null,
  ) {}

  queueChanged(): void {
    this.dirty = true;
    this.schedule(QUEUE_DELAY);
  }
  placeChanged(): void {
    this.schedule(PLACE_DELAY);
  }
  private schedule(delay: number): void {
    const at = Date.now() + delay;
    if (this.timer && this.due <= at) {
      return;
    }
    this.cancel();
    this.due = at;
    this.timer = setTimeout(() => this.flush(), delay);
  }
  private cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = null;
  }
  flush(): void {
    this.cancel();
    const now = this.read();
    if (!now) {
      return;
    }
    const {saved, positionMs} = now;
    const {entries, index} = saved;
    const outside = index < this.from || index >= this.to || (this.to < entries.length && index > this.to - 100);
    if (this.dirty || outside) {
      this.dirty = false;
      this.from = Math.max(0, index - SAVE_BEHIND);
      this.to = Math.min(entries.length, index + SAVE_AHEAD);
      this.write(QUEUE, pack(saved, this.from, this.to));
    }
    this.write(PLACE, JSON.stringify({key: entries[index].key, positionMs: Math.round(positionMs)}));
  }
  forget(): void {
    this.cancel();
    this.dirty = false;
    this.from = this.to = 0;
    this.work = this.work
      .then(() => this.storage.removeItem(QUEUE))
      .then(() => this.storage.removeItem(PLACE))
      .catch(() => undefined);
  }
  private write(key: string, value: string): void {
    // One after another, so an old write can never land on top of a newer one.
    this.work = this.work.then(() => this.storage.setItem(key, value)).catch(() => undefined);
  }

  async load(serverId: string): Promise<{saved: SavedQueue; positionMs: number} | null> {
    try {
      await this.work;
      const [queue, place] = await Promise.all([this.storage.getItem(QUEUE), this.storage.getItem(PLACE)]);
      const saved = queue ? unpack(queue) : null;
      if (!saved || saved.serverId !== serverId) {
        return null;
      }
      const at = place ? JSON.parse(place) : null;
      const index = at ? saved.entries.findIndex((e) => e.key === at.key) : -1;
      return index < 0 ? {saved, positionMs: 0} : {saved: {...saved, index}, positionMs: Number(at.positionMs) || 0};
    } catch {
      return null;
    }
  }
}

function pack(q: SavedQueue, from: number, to: number): string {
  const entries = q.entries.slice(from, to);
  const {original, ...rest} = q;
  let order: number[] | null = null;
  if (original) {
    const at = new Map(entries.map((e, i) => [e.key, i]));
    order = original.map((e) => at.get(e.key)).filter((i): i is number => i !== undefined);
  }
  return JSON.stringify({...rest, entries, index: q.index - from, order});
}
function unpack(text: string): SavedQueue | null {
  const {order, ...q} = JSON.parse(text) as Omit<SavedQueue, 'original'> & {order: number[] | null};
  if (!Array.isArray(q.entries) || !q.entries[q.index]) {
    return null;
  }
  const original: QueueEntry[] | null = order && order.map((i) => q.entries[i]);
  return {...q, original};
}
