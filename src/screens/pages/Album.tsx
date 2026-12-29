import type {JSX} from 'react';
import {useApp, useServer} from '../../app/context';
import type {PlayContext} from '../../shared';
import {Await, countSongs, Cover, Empty, PlayButtons, SongList} from '../parts';
import {useLoad} from '../useLoad';

export function AlbumPage(p: {id: string}): JSX.Element {
  const app = useApp();
  const server = useServer();
  const loaded = useLoad(() => server.album(p.id), [server, p.id]);
  return (
    <Await from={loaded}>
      {({album, songs}) => {
        const {artistId} = album;
        const context: PlayContext = {type: 'album', id: album.id, name: album.name};
        const details = [album.year, countSongs(songs.length)].filter(Boolean).join(' · ');
        return (
          <>
            <header className="top">
              <Cover artId={album.artId} size={800} name={album.name} />
              <h1>{album.name}</h1>
              {artistId === undefined ? (
                <p>{album.artist}</p>
              ) : (
                <button type="button" onClick={() => app.go({name: 'artist', id: artistId})}>
                  {album.artist}
                </button>
              )}
              <p className="detail">{details}</p>
              <PlayButtons songs={songs} context={context} />
            </header>
            {songs.length === 0 ? <Empty>No songs here.</Empty> : <SongList songs={songs} context={context} />}
          </>
        );
      }}
    </Await>
  );
}
