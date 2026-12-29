import type {JSX} from 'react';
import {useServer} from '../../app/context';
import {ArtistGrid, Growing} from '../parts';
import {usePages} from '../useLoad';

export function ArtistsPage(): JSX.Element {
  const server = useServer();
  const pages = usePages((offset, limit) => server.artists(offset, limit));
  return (
    <>
      <h1>Artists</h1>
      <Growing from={pages} empty="No artists here.">
        {(artists) => <ArtistGrid artists={artists} />}
      </Growing>
    </>
  );
}
