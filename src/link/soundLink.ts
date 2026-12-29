import {BINS, type Hearing} from '../sound/output';

export const SOUND_CHANNEL = 'afterglow-sound';
const SEND_MS = 25;

/** Lets the show window hear what plays in the control window. Returns a function that ends it. */
export function sendSound(channel: BroadcastChannel, hearing: Hearing, wanted: () => boolean): () => void {
  const smooth = new Uint8Array(BINS);
  const raw = new Uint8Array(BINS);
  const timer = setInterval(() => {
    if (!wanted()) return;
    hearing.hear(smooth, raw);
    channel.postMessage({smooth, raw});
  }, SEND_MS);
  return () => {
    clearInterval(timer);
    channel.close();
  };
}

export function receiveSound(channel: BroadcastChannel): Hearing {
  let last: {smooth: Uint8Array; raw: Uint8Array} | null = null;
  channel.onmessage = (e: MessageEvent) => {
    last = e.data as {smooth: Uint8Array; raw: Uint8Array};
  };
  return {
    hear(smooth, raw) {
      if (last === null) return;
      smooth.set(last.smooth);
      raw.set(last.raw);
    },
  };
}
