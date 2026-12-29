import {useEffect, useState, type JSX} from 'react';
import {useServer} from '../../app/context';
import {AlbumGrid, ArtistGrid, Await, Empty, SongList} from '../parts';
import {useLoad} from '../useLoad';

const WAIT_MS = 250;
const LIMIT = 20;

export function SearchPage(): JSX.Element {
  const [text, setText] = useState('');
  const [wanted, setWanted] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setWanted(text.trim()), WAIT_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <>
      <h1>Search</h1>
      <input
        type="search"
        aria-label="Search your music"
        placeholder="Search your music"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {/* A new key drops the last answer at once. */}
      {wanted !== '' && <Results key={wanted} text={wanted} />}
    </>
  );
}

function Results(p: {text: string}): JSX.Element {
  const server = useServer();
  const loaded = useLoad(() => server.search(p.text, LIMIT), [server, p.text]);
  return (
    <Await from={loaded}>
      {({artists, albums, songs}) => (
        <>
          {artists.length + albums.length + songs.length === 0 && <Empty>Nothing found.</Empty>}
          {songs.length > 0 && (
            <section>
              <h2>Songs</h2>
              <SongList songs={songs} context={{type: 'songs', name: p.text}} />
            </section>
          )}
          {albums.length > 0 && (
            <section>
              <h2>Albums</h2>
              <AlbumGrid albums={albums} />
            </section>
          )}
          {artists.length > 0 && (
            <section>
              <h2>Artists</h2>
              <ArtistGrid artists={artists} />
            </section>
          )}
        </>
      )}
    </Await>
  );
}
