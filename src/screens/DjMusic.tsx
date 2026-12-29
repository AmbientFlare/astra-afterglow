import {useRef, type JSX} from 'react';
import {useApp, usePlayer, useServer} from '../app/context';
import {addToQueue} from '../app/playing';
import {applyQueueEnd} from '../app/run';
import type {QueueEnd} from '../contracts';
import {askPlaylist, queueSongs} from '../app/playlists';
import type {Playlist, Song} from '../shared';
import {useStore} from '../store/useStore';
import {Await, countSongs, Empty} from './parts';
import {Choice} from './Choice';
import {DiscoverChoice} from './DiscoverChoice';
import {QueueList} from './QueueList';
import {PickList, SongFinder} from './SongFinder';
import {errorWords, useLoad} from './useLoad';

const QUEUE_END: Record<QueueEnd, string> = {similar: 'Similar songs', repeat: 'Repeat it', stop: 'Stop'};

/** Gets music into the queue without leaving the DJ page. */
export function DjMusic(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const {playlistsAt} = useStore(app.view);
  const {whenQueueEnds} = useStore(app.settings);
  const {queue} = usePlayer();
  const lists = useLoad(() => server.playlists(), [server, playlistsAt]);
  const busy = useRef(false);

  const withSongs = async (list: Playlist, use: (songs: Song[]) => void): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    try {
      const {songs} = await server.playlist(list.id);
      if (songs.length === 0) app.notify('This playlist is empty.');
      else use(songs);
    } catch (error) {
      app.notify(errorWords(error));
    }
    busy.current = false;
  };
  const play = (list: Playlist): Promise<void> =>
    withSongs(list, (songs) => app.player.play(songs, {context: {type: 'playlist', id: list.id, name: list.name}}));
  const add = (song: Song): void => addToQueue(app, [song], song.title);

  return (
    <>
      <section className="list">
        <h2>Queue</h2>
        {/* The queue is back when the box is empty again. */}
        <SongFinder
          label="Find a song to add"
          limit={20}
          enter="add it to the queue"
          pick={add}
          results={(songs) => <PickList songs={songs} button="Add to queue" pick={add} />}
        >
          <QueueList />
        </SongFinder>
        <button type="button" disabled={queue.length === 0} onClick={() => askPlaylist(app, queueSongs(app))}>
          Save the queue as a playlist
        </button>
        <Choice
          label="When it ends"
          value={whenQueueEnds}
          from={QUEUE_END}
          pick={(when) => {
            app.settings.set({whenQueueEnds: when});
            applyQueueEnd(app.player, when);
          }}
        />
        {whenQueueEnds === 'similar' && <DiscoverChoice />}
      </section>
      <section className="list">
        <h2>Load a playlist</h2>
        <Await from={lists}>
          {(all) =>
            all.length === 0 ? (
              <Empty>No playlists yet.</Empty>
            ) : (
              <ul className="files stacked">
                {all.map((one) => (
                  <li key={one.id}>
                    <span className="file-name">{one.name}</span>
                    <span className="detail">{one.songCount === undefined ? '' : countSongs(one.songCount)}</span>
                    <span className="tools">
                      <button type="button" aria-label={`Play now: ${one.name}`} onClick={() => void play(one)}>
                        Play now
                      </button>
                      <button
                        type="button"
                        aria-label={`Add to queue: ${one.name}`}
                        onClick={() => void withSongs(one, (songs) => addToQueue(app, songs, countSongs(songs.length)))}
                      >
                        Add to queue
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Await>
        <button type="button" onClick={() => app.go({name: 'importPlaylist'})}>
          Import a playlist
        </button>
      </section>
    </>
  );
}
