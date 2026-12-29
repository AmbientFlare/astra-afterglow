/** How fast the whole picture may get brighter, per second, where 1 is black to white. */
const RISE = 0.45;
/** Jumps smaller than this never look like a flash. */
const FREE = 0.04;

/**
 * Keeps the whole wall from flashing: the picture may go dark at any speed, but
 * only gets brighter slowly. Returns how much of the light to keep, 0..1.
 */
export class Calm {
  private level = 0;

  keep(brightness: number, dt: number): number {
    const most = this.level + RISE * dt;
    this.level = Math.min(brightness, most);
    return brightness <= most + FREE ? 1 : (most + FREE) / brightness;
  }
}
