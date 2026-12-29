import type {JSX, ReactNode} from 'react';
import {useApp, useServer} from '../../app/context';
import type {Look, MusicServer} from '../../shared';
import {useStore} from '../../store/useStore';
import {AlbumGrid, ArtistGrid, Await, Empty, PlaylistGrid} from '../parts';
import {useLoad} from '../useLoad';

const ROW = 12;
const QUICK = 6;

/** A row that fails is left out; only when all fail is the server the problem. */
async function loadHome(server: MusicServer, look: Look) {
  const [recent, newest, playlists, artists] = await Promise.allSettled([
    server.albums({sort: 'recent', offset: 0, limit: ROW}),
    server.albums({sort: 'newest', offset: 0, limit: ROW}),
    server.playlists(),
    look === 'big' ? server.artists(0, ROW) : Promise.resolve({items: [], hasMore: false}),
  ] as const);
  if (recent.status === 'rejected' && newest.status === 'rejected' && playlists.status === 'rejected') {
    throw recent.reason;
  }
  return {
    recent: recent.status === 'fulfilled' ? recent.value.items : [],
    newest: newest.status === 'fulfilled' ? newest.value.items : [],
    playlists: playlists.status === 'fulfilled' ? playlists.value.slice(0, ROW) : [],
    artists: artists.status === 'fulfilled' ? artists.value.items : [],
  };
}

/** Familiar puts playlists on top as quick picks. Big and smooth leads with large covers. */
export function HomePage(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const {homeLook} = useStore(app.settings);
  const big = homeLook === 'big';
  const home = useLoad(() => loadHome(server, homeLook), [server, homeLook]);
  return (
    <>
      <h1>Home</h1>
      <Await from={home}>
        {({recent, newest, playlists, artists}) => (
          <>
            {recent.length + newest.length + playlists.length + artists.length === 0 && (
              <Empty>There is no music here yet.</Empty>
            )}
            {!big && playlists.length > 0 && (
              <Row kind="quick" title="Quick picks">
                <PlaylistGrid playlists={playlists.slice(0, QUICK)} />
              </Row>
            )}
            {recent.length > 0 && (
              <Row kind="lead" title={big ? 'Pick up where you left off' : 'Jump back in'}>
                <AlbumGrid albums={recent} />
              </Row>
            )}
            {artists.length > 0 && (
              <Row title="Your artists">
                <ArtistGrid artists={artists} />
              </Row>
            )}
            {newest.length > 0 && (
              <Row title="Newly added">
                <AlbumGrid albums={newest} />
              </Row>
            )}
            {big && playlists.length > 0 && (
              <Row title="Your playlists">
                <PlaylistGrid playlists={playlists} />
              </Row>
            )}
          </>
        )}
      </Await>
    </>
  );
}

function Row(p: {title: string; kind?: 'quick' | 'lead'; children: ReactNode}): JSX.Element {
  return (
    <section className={`row ${p.kind ?? ''}`}>
      <h2>{p.title}</h2>
      {p.children}
    </section>
  );
}
