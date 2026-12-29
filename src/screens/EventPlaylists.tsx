import {useEffect, useState, type JSX} from 'react';
import {useApp, useServer} from '../app/context';
import {applyQueueEnd} from '../app/run';
import {savingOf, startSaving, stopSaving} from '../app/saving';
import type {SavedPlaylist} from '../contracts';
import {useStore} from '../store/useStore';
import {Await, countSongs, Empty} from './parts';
import {useLoad} from './useLoad';

/** Playlists kept on this computer, and the ones on the server to keep. */
export function EventPlaylists(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const serverId = server.profile.id;
  const saving = useStore(savingOf(app));
  const mine = saving.serverId === serverId;
  const result = mine ? saving.result : null;
  const [saved, setSaved] = useState<SavedPlaylist[]>([]);
  const [problem, setProblem] = useState('');
  const {playlistsAt} = useStore(app.view);
  const onServer = useLoad(() => server.playlists(), [server, playlistsAt]);

  useEffect(() => {
    let live = true;
    app.saver.list(serverId).then(
      (all) => {
        if (live) setSaved(all);
      },
      () => {
        if (live) setProblem('The saved playlists could not be read.');
      },
    );
    return () => {
      live = false;
    };
  }, [app, serverId]);

  // A save that just finished takes the place of the older one.
  useEffect(() => {
    if (result !== null) setSaved((all) => [...all.filter((one) => one.id !== result.id), result]);
  }, [result]);

  const remove = async (one: SavedPlaylist): Promise<void> => {
    try {
      await app.saver.remove(one.id);
      setSaved((all) => all.filter((other) => other.id !== one.id));
    } catch {
      setProblem(`${one.name} could not be removed.`);
    }
  };

  const {progress} = saving;
  if (server.profile.kind === 'local') {
    return (
      <section>
        <h2>Ready for the event</h2>
        <p className="detail">Your music is on this computer, so it plays with no internet. There is nothing to save.</p>
      </section>
    );
  }
  return (
    <>
      <section>
        <h2>Saved on this computer</h2>
        <p className="detail">These play with no internet.</p>
        {problem !== '' && <p role="alert">{problem}</p>}
        {saved.length === 0 && <Empty>Nothing saved yet.</Empty>}
        <ul className="saved">
          {saved.map((one) => (
            <Saved key={one.id} playlist={one} busy={mine && saving.running} remove={() => void remove(one)} />
          ))}
        </ul>
      </section>
      <section>
        <h2>Save for the event</h2>
        {mine && saving.running && (
          <>
            <p role="status">Saving {saving.name}. Keep this window open.</p>
            <div className="actions">
              <button type="button" onClick={() => stopSaving(app)}>
                Stop saving
              </button>
            </div>
          </>
        )}
        {mine && progress !== null && (
          <p role="status">{`Saved for tonight: ${progress.done} of ${progress.total}`}</p>
        )}
        {mine && saving.error !== '' && <p role="alert">{saving.error}</p>}
        <Await from={onServer}>
          {(playlists) =>
            playlists.length === 0 ? (
              <Empty>No playlists yet.</Empty>
            ) : (
              <div className="choices">
                {playlists.map((one) => (
                  <button key={one.id} type="button" disabled={saving.running} onClick={() => void startSaving(app, one)}>
                    {`Save ${one.name}`}
                  </button>
                ))}
              </div>
            )
          }
        </Await>
      </section>
    </>
  );
}

function Saved(p: {playlist: SavedPlaylist; busy: boolean; remove(): void}): JSX.Element {
  const app = useApp();
  const {id, serverId, name, songs, failed} = p.playlist;
  // One stray click must not throw away the music for tonight.
  const [sure, setSure] = useState(false);
  const play = (): void => {
    app.player.play(songs, {context: {type: 'playlist', id: id.slice(serverId.length + 1), name}});
    applyQueueEnd(app.player, app.settings.get().whenQueueEnds);
  };
  return (
    <li>
      <span className="name">{name}</span>
      <span className="detail">{countSongs(songs.length)}</span>
      <div className="actions">
        <button type="button" disabled={songs.length === 0} onClick={play}>
          {`Play ${name}`}
        </button>
        {sure ? (
          <>
            <button type="button" disabled={p.busy} onClick={p.remove}>
              Yes, remove it
            </button>
            <button type="button" onClick={() => setSure(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" disabled={p.busy} onClick={() => setSure(true)}>
            {`Remove ${name}`}
          </button>
        )}
      </div>
      {failed.map((one, i) => (
        <p key={i} className="warning">{`${one.title}: ${one.reason}`}</p>
      ))}
    </li>
  );
}
