import type {Channel} from '../link/link';
import type {App} from './app';

/** The little player under the toolbar button talks to the real one over this. */
export const REMOTE = 'afterglow-remote';

export type Ask =
  | {ask: 'hello' | 'playPause' | 'previous' | 'next' | 'show'}
  | {ask: 'seek' | 'volume'; to: number};
export interface Now {
  title: string;
  artist: string;
  album: string;
  /** Address of the cover, or ''. */
  cover: string;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
}

const COVER_SIZE = 400;

export function answerRemote(app: App, channel: Channel, showMe: () => void): void {
  const {player} = app;
  const now = (): Now => {
    const {queue, index, phase} = player.getState();
    const song = queue[index]?.song;
    const {server} = app.view.get();
    return {
      title: song?.title ?? '',
      artist: song?.artist ?? '',
      album: song?.album ?? '',
      cover: song?.artId === undefined || server === null ? '' : server.artUrl(song.artId, COVER_SIZE),
      playing: ['playing', 'loading', 'reconnecting'].includes(phase),
      ...player.position(),
      volume: app.settings.get().volume,
    };
  };
  /** The position is left out: the little player asks for it while it is open. */
  const mark = (): string => JSON.stringify({...now(), positionMs: 0});
  let last = '';
  const tell = (): void => {
    last = mark();
    channel.postMessage(now());
  };
  channel.onmessage = ({data}: MessageEvent<Ask | Now>) => {
    if (!('ask' in data)) return;
    switch (data.ask) {
      case 'hello':
        return tell();
      case 'show':
        return showMe();
      case 'previous':
        return player.previous();
      case 'next':
        return player.next();
      case 'seek':
        return player.seek(data.to);
      case 'volume':
        return app.settings.set({volume: data.to});
      case 'playPause':
        if (now().playing) player.pause();
        else player.resume();
    }
  };
  const tellNews = (): void => {
    if (mark() !== last) tell();
  };
  player.subscribe(tellNews);
  app.settings.subscribe(tellNews);
}

/** Brings the tab this runs in to the front. */
export async function showThisTab(): Promise<void> {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id === undefined) return;
  await chrome.tabs.update(tab.id, {active: true});
  await chrome.windows.update(tab.windowId, {focused: true});
}
