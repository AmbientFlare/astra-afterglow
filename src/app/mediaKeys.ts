import type {App} from './app';

/** The computer's own play and skip keys, and the song name it shows beside them. */
export function connectMediaKeys(app: App, session: MediaSession | undefined): void {
  if (session === undefined) return;
  const {player} = app;
  // Without these the browser would pause the sound behind the app's back.
  session.setActionHandler('play', () => player.resume());
  session.setActionHandler('pause', () => player.pause());
  session.setActionHandler('previoustrack', () => player.previous());
  session.setActionHandler('nexttrack', () => player.next());
  const show = (): void => {
    const {queue, index, phase} = player.getState();
    const song = queue[index]?.song;
    session.playbackState = song === undefined ? 'none' : phase === 'paused' ? 'paused' : 'playing';
    if (session.metadata?.title === song?.title && session.metadata?.artist === song?.artist) return;
    session.metadata = song === undefined ? null : new MediaMetadata({title: song.title, artist: song.artist, album: song.album});
  };
  player.subscribe(show);
  show();
}
