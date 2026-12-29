import type {JSX} from 'react';
import {useApp} from '../app/context';
import type {Song} from '../shared';
import {useStore} from '../store/useStore';

/** Says why a song by someone new is playing, with a way to hear more of them. */
export function NewToYou(p: {song: Song}): JSX.Element | null {
  const app = useApp();
  const after = useStore(app.view).news[p.song.id];
  const {artist, artistId} = p.song;
  if (after === undefined) return null;
  return (
    <p className="new-to-you">
      New to you{after === '' ? '' : `. Goes with ${after}`}
      {artistId !== undefined && (
        <button type="button" onClick={() => app.go({name: 'artist', id: artistId})}>
          {`More of ${artist}`}
        </button>
      )}
    </p>
  );
}
