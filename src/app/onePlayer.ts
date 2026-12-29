const TURN = 'astra-music-player';

/**
 * Waits until this is the only player: two would play over each other. It goes
 * on by itself when the other one closes.
 */
export function takeTurn(locks: LockManager | undefined, onWait: () => void): Promise<void> {
  if (locks === undefined) return Promise.resolve();
  return new Promise((resolve, reject) => {
    // Held until this window closes.
    const hold = (): Promise<never> => {
      resolve();
      return new Promise(() => undefined);
    };
    locks
      .request(TURN, {ifAvailable: true}, (lock) => {
        if (lock !== null) return hold();
        onWait();
        void locks.request(TURN, hold);
        return undefined;
      })
      .catch(reject);
  });
}
