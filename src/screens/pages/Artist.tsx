import type {JSX} from 'react';
import {useServer} from '../../app/context';
import type {Artist, MusicServer} from '../../shared';
import {AlbumGrid, Await, Cover, Empty, SongList} from '../parts';
import {useLoad} from '../useLoad';

const TOP_SONGS = 10;

export function ArtistPage(p: {id: string}): JSX.Element {
  const server = useServer();
  const loaded = useLoad(() => server.artist(p.id), [server, p.id]);
  return (
    <Await from={loaded}>
      {({artist, albums, bio}) => (
        <>
          <header className="top">
            <Cover artId={artist.artId} size={800} name={artist.name} />
            <h1>{artist.name}</h1>
            {bio !== undefined && bio !== '' && <p className="bio">{bio}</p>}
          </header>
          <TopSongs server={server} artist={artist} />
          <section>
            <h2>Albums</h2>
            {albums.length === 0 ? <Empty>No albums here.</Empty> : <AlbumGrid albums={albums} />}
          </section>
        </>
      )}
    </Await>
  );
}

/** An extra: many servers have none, so it stays out of the way until it has songs. */
function TopSongs(p: {server: MusicServer; artist: Artist}): JSX.Element | null {
  const {server, artist} = p;
  const {data} = useLoad(() => server.topSongs(artist, TOP_SONGS), [server, artist.id]);
  if (data === undefined || data.length === 0) {
    return null;
  }
  return (
    <section>
      <h2>Top songs</h2>
      <SongList songs={data} context={{type: 'artist', id: artist.id, name: artist.name}} />
    </section>
  );
}
