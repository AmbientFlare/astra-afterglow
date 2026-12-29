import type {JSX} from 'react';
import {useApp, useServer} from '../../app/context';
import {addToQueue} from '../../app/playing';
import type {Genre, PlayContext} from '../../shared';
import {Growing, SongList} from '../parts';
import {SongFinder} from '../SongFinder';
import {usePages} from '../useLoad';

export function SongsPage(p: {favorite?: boolean; genre?: Genre}): JSX.Element {
  const app = useApp();
  const server = useServer();
  const pages = usePages((offset, limit) => server.songs({favorite: p.favorite, genre: p.genre, offset, limit}));
  const title = p.genre?.name ?? (p.favorite ? 'Favorite songs' : 'Songs');
  const context: PlayContext = p.genre
    ? {type: 'genre', id: p.genre.id, name: p.genre.name}
    : {type: 'songs', name: title};
  const list = (
    <Growing from={pages} empty="No songs here.">
      {(songs) => <SongList songs={songs} context={context} />}
    </Growing>
  );
  return (
    <>
      <h1>{title}</h1>
      {context.type === 'songs' && !p.favorite ? (
        <SongFinder
          label="Type to find a song"
          limit={100}
          enter="add it to the queue"
          pick={(song) => addToQueue(app, [song], song.title)}
          typeAnywhere
          results={(songs, text) => <SongList songs={songs} context={{type: 'songs', name: text}} />}
        >
          {list}
        </SongFinder>
      ) : (
        list
      )}
    </>
  );
}
