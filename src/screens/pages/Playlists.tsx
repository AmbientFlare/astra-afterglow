import type {JSX} from 'react';
import {useApp, useServer} from '../../app/context';
import {playlistsChanged} from '../../app/playlists';
import {useStore} from '../../store/useStore';
import {NewPlaylist} from '../NewPlaylist';
import {Await, Empty, PlaylistGrid} from '../parts';
import {useLoad} from '../useLoad';

export function PlaylistsPage(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const {playlistsAt} = useStore(app.view);
  const loaded = useLoad(() => server.playlists(), [server, playlistsAt]);
  return (
    <>
      <h1>Playlists</h1>
      <NewPlaylist
        songIds={[]}
        made={(one) => {
          playlistsChanged(app);
          app.go({name: 'playlist', id: one.id});
        }}
      />
      <p className="import-link">
        <button type="button" onClick={() => app.go({name: 'importPlaylist'})}>
          Import a playlist
        </button>
      </p>
      <Await from={loaded}>
        {(playlists) =>
          playlists.length === 0 ? <Empty>No playlists yet.</Empty> : <PlaylistGrid playlists={playlists} />
        }
      </Await>
    </>
  );
}
