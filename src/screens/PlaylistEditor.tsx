import {useRef, useState, type JSX} from 'react';
import {useApp, useServer} from '../app/context';
import {playlistsChanged} from '../app/playlists';
import type {Playlist, Song} from '../shared';
import {DragList} from './DragList';
import {PickList, SongFinder} from './SongFinder';
import {errorWords} from './useLoad';

interface Row {
  key: string;
  song: Song;
}

/** Adds, removes and moves songs. A change shows at once; when the server refuses it, the list is read again. */
export function PlaylistEditor(p: {
  playlist: Playlist;
  songs: Song[];
  changed(songs: Song[]): void;
  renamed(name: string): void;
}): JSX.Element {
  const app = useApp();
  const server = useServer();
  const {id} = p.playlist;
  const nextKey = useRef(0);
  const row = (song: Song): Row => ({key: String(nextKey.current++), song});
  const [rows, setRows] = useState(() => p.songs.map(row));
  const [name, setName] = useState(p.playlist.name);
  const [sure, setSure] = useState(false);
  const latest = useRef(rows);
  // One change at a time: each one counts on the rows before it.
  const line = useRef(Promise.resolve());
  /** Goes up when a change failed: those waiting behind it counted on it. */
  const round = useRef(0);

  const show = (next: Row[]): void => {
    latest.current = next;
    setRows(next);
    p.changed(next.map((one) => one.song));
  };
  const change = (next: Row[], ask: () => Promise<void>): void => {
    const before = latest.current;
    const mine = round.current;
    show(next);
    line.current = line.current.then(async () => {
      if (mine !== round.current) return;
      try {
        await ask();
        playlistsChanged(app);
      } catch (error) {
        round.current++;
        app.notify(errorWords(error));
        const real = await server.playlist(id).then(({songs}) => songs.map(row), () => before);
        round.current++;
        show(real);
      }
    });
  };
  /** For what does not touch the rows. */
  const run = (ask: () => Promise<void>, then: () => void): void => {
    line.current = line.current.then(ask).then(
      () => {
        then();
        playlistsChanged(app);
      },
      (error: unknown) => app.notify(errorWords(error)),
    );
  };

  const add = (song: Song): void => {
    app.notify(`${song.title} was added.`);
    change([...latest.current, row(song)], () => server.addToPlaylist(id, [song.id]));
  };
  const remove = (key: string): void => {
    const at = latest.current.findIndex((one) => one.key === key);
    if (at < 0) return;
    const {song} = latest.current[at];
    change(latest.current.filter((one) => one.key !== key), () => server.removeFromPlaylist(id, song, at));
  };
  const move = (key: string, to: number): void => {
    const at = latest.current.findIndex((one) => one.key === key);
    if (at < 0) return;
    const next = latest.current.slice();
    const [one] = next.splice(at, 1);
    next.splice(to, 0, one);
    change(next, () => server.movePlaylistSong(id, one.song, at, to));
  };

  return (
    <div className="editor">
      <SongFinder
        label="Find songs to add"
        limit={20}
        enter="add it to this playlist"
        pick={add}
        results={(songs) => <PickList songs={songs} button="Add" pick={add} />}
      />
      <DragList
        className="playlist-rows"
        keys={rows.map((one) => one.key)}
        name={(at) => rows[at].song.title}
        move={move}
        row={(at) => {
          const {key, song} = rows[at];
          return (
            <>
              <span className="name">{song.title}</span>
              <span className="detail">{song.artist}</span>
              <button type="button" className="still" aria-label={`Remove ${song.title}`} title="Remove" onClick={() => remove(key)}>
                ×
              </button>
            </>
          );
        }}
      />
      {server.renamePlaylist !== undefined && (
        <form
          className="actions"
          onSubmit={(e) => {
            e.preventDefault();
            const next = name.trim();
            if (next !== '') run(async () => server.renamePlaylist?.(id, next), () => p.renamed(next));
          }}
        >
          <input aria-label="Playlist name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" disabled={name.trim() === '' || name.trim() === p.playlist.name}>
            Rename
          </button>
        </form>
      )}
      <div className="actions">
        {sure ? (
          <>
            <button
              type="button"
              onClick={() =>
                run(
                  () => server.deletePlaylist(id),
                  () => {
                    app.notify(`${p.playlist.name} was deleted.`);
                    app.back();
                  },
                )
              }
            >
              Yes, delete it
            </button>
            <button type="button" onClick={() => setSure(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setSure(true)}>
            Delete this playlist
          </button>
        )}
      </div>
    </div>
  );
}
