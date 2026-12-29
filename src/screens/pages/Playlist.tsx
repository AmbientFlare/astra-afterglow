import {useState, type JSX} from 'react';
import {useServer} from '../../app/context';
import type {PlayContext, Playlist, Song} from '../../shared';
import {Await, countSongs, Cover, Empty, PlayButtons, SongList} from '../parts';
import {PlaylistEditor} from '../PlaylistEditor';
import {useLoad} from '../useLoad';

export function PlaylistPage(p: {id: string}): JSX.Element {
  const server = useServer();
  const loaded = useLoad(() => server.playlist(p.id), [server, p.id]);
  return <Await from={loaded}>{(one) => <Loaded playlist={one.playlist} songs={one.songs} />}</Await>;
}

function Loaded(p: {playlist: Playlist; songs: Song[]}): JSX.Element {
  const [songs, setSongs] = useState(p.songs);
  const [name, setName] = useState(p.playlist.name);
  // An empty one was most likely just made, to be filled.
  const [editing, setEditing] = useState(p.playlist.editable && p.songs.length === 0);
  const playlist = {...p.playlist, name};
  const context: PlayContext = {type: 'playlist', id: playlist.id, name};
  return (
    <>
      <header className="top">
        <Cover artId={playlist.artId} size={800} name={name} />
        <h1>{name}</h1>
        <p className="detail">{countSongs(songs.length)}</p>
        <PlayButtons songs={songs} context={context} />
        {playlist.editable && (
          <button type="button" aria-pressed={editing} onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : 'Edit playlist'}
          </button>
        )}
      </header>
      {editing ? (
        <PlaylistEditor playlist={playlist} songs={songs} changed={setSongs} renamed={setName} />
      ) : songs.length === 0 ? (
        <Empty>This playlist is empty.</Empty>
      ) : (
        <SongList songs={songs} context={context} />
      )}
    </>
  );
}
