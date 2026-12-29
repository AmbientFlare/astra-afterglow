/** Keeps the screen on. Browsers take that back whenever the window is covered, so it is asked for again. */
export function createAwake(doc: Document = document, nav: Navigator = navigator): (on: boolean) => void {
  let wanted = false;
  let held: WakeLockSentinel | null = null;
  let asking = false;
  const ask = async (): Promise<void> => {
    if (!wanted || held !== null || asking || doc.visibilityState !== 'visible' || !nav.wakeLock) return;
    asking = true;
    try {
      const got = await nav.wakeLock.request('screen');
      held = got;
      got.addEventListener('release', () => {
        if (held === got) held = null;
      });
      if (!wanted) await got.release();
    } catch {
      // Refused, on a low battery for example. The next look at the window asks again.
    } finally {
      asking = false;
    }
  };
  doc.addEventListener('visibilitychange', () => void ask());
  return (on) => {
    wanted = on;
    if (on) void ask();
    else void held?.release().catch(() => undefined);
  };
}
