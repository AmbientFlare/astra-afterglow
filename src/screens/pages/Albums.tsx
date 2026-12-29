import type {JSX} from 'react';
import {useServer} from '../../app/context';
import type {Genre} from '../../shared';
import {AlbumGrid, Growing} from '../parts';
import {usePages} from '../useLoad';

export function AlbumsPage(p: {favorite?: boolean; genre?: Genre}): JSX.Element {
  const server = useServer();
  const pages = usePages((offset, limit) =>
    server.albums({sort: 'name', favorite: p.favorite, genre: p.genre, offset, limit}),
  );
  return (
    <>
      <h1>{p.genre?.name ?? (p.favorite ? 'Favorite albums' : 'Albums')}</h1>
      <Growing from={pages} empty="No albums here.">
        {(albums) => <AlbumGrid albums={albums} />}
      </Growing>
    </>
  );
}
