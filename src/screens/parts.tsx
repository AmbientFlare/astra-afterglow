import {useCallback, useContext, useEffect, useRef, useState, type JSX, type ReactNode} from 'react';
import {useApp, usePlayer, useServer} from '../app/context';
import {askPlaylist} from '../app/playlists';
import {addToQueue, isPlaying} from '../app/playing';
import type {Album, Artist, PlayContext, Playlist, Song} from '../shared';
import {VisualContext} from '../visuals/Visual';
import {clock} from './clock';
import {useCoverSource} from './useCoverSource';
import type {Loaded, Pages} from './useLoad';

export function Loading(): JSX.Element {
  return <p className="loading">Loading…</p>;
}

export function Empty(p: {children: ReactNode}): JSX.Element {
  return <p className="empty">{p.children}</p>;
}

export function Failed(p: {message: string; retry(): void}): JSX.Element {
  return (
    <div className="failed" role="alert">
      <p>{p.message}</p>
      <button type="button" onClick={p.retry}>
        Try again
      </button>
    </div>
  );
}

/** Loading, failed with Try again, or the content. */
export function Await<T>(p: {from: Loaded<T>; children(data: T): ReactNode}): JSX.Element {
  if (p.from.error !== undefined) {
    return <Failed message={p.from.error} retry={p.from.retry} />;
  }
  if (p.from.data === undefined) {
    return <Loading />;
  }
  return <>{p.children(p.from.data)}</>;
}

/** The same for a long list, which grows when its end scrolls into view. */
export function Growing<T>(p: {from: Pages<T>; empty: string; children(items: T[]): ReactNode}): JSX.Element {
  const {items, loading, error, hasMore, more} = p.from;
  const end = useRef<HTMLDivElement>(null);
  const waiting = hasMore && !loading && error === undefined;
  useEffect(() => {
    if (!waiting || end.current === null) return;
    // A new observer after each page also fires when the end is still in view.
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some((entry) => entry.isIntersecting)) more();
      },
      {rootMargin: '600px'},
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [waiting, items.length, more]);
  return (
    <>
      {items.length > 0 && p.children(items)}
      {items.length === 0 && !loading && error === undefined && <Empty>{p.empty}</Empty>}
      {error !== undefined && <Failed message={error} retry={more} />}
      {loading && <Loading />}
      <div ref={end} />
    </>
  );
}

/** Decoration only: the name beside it is what a screen reader hears. */
export function Cover(p: {artId?: string; size: number; name: string}): JSX.Element {
  const server = useServer();
  const [broken, setBroken] = useState('');
  const url = p.artId === undefined ? '' : server.artUrl(p.artId, p.size);
  const tools = useContext(VisualContext);
  const open = useCallback(async (address: string) => (await tools!.find(address)).blob, [tools]);
  const src = useCoverSource(url, tools === null ? undefined : open);
  if (src === '' || url === broken) {
    return (
      <span className="cover cover-plain" aria-hidden="true">
        {p.name.trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  return <img className="cover" src={src} alt="" loading="lazy" onError={() => setBroken(url)} />;
}

/** Opens the artist, when the server says who it is. */
function ArtistName(p: {id?: string; name: string}): JSX.Element {
  const app = useApp();
  const {id} = p;
  if (id === undefined || p.name === '') return <span className="detail">{p.name}</span>;
  return (
    <button type="button" className="detail artist-link" onClick={() => app.go({name: 'artist', id})}>
      {p.name}
    </button>
  );
}

export function AlbumGrid(p: {albums: Album[]}): JSX.Element {
  const app = useApp();
  return (
    <ul className="grid">
      {p.albums.map((album) => (
        <li key={album.id}>
          <button type="button" onClick={() => app.go({name: 'album', id: album.id})}>
            <Cover artId={album.artId} size={400} name={album.name} />
            <span className="name">{album.name}</span>
          </button>
          <ArtistName id={album.artistId} name={album.artist} />
        </li>
      ))}
    </ul>
  );
}

export function ArtistGrid(p: {artists: Artist[]}): JSX.Element {
  const app = useApp();
  return (
    <ul className="grid artists">
      {p.artists.map((artist) => (
        <li key={artist.id}>
          <button type="button" onClick={() => app.go({name: 'artist', id: artist.id})}>
            <Cover artId={artist.artId} size={400} name={artist.name} />
            <span className="name">{artist.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PlaylistGrid(p: {playlists: Playlist[]}): JSX.Element {
  const app = useApp();
  return (
    <ul className="grid">
      {p.playlists.map((playlist) => (
        <li key={playlist.id}>
          <button type="button" onClick={() => app.go({name: 'playlist', id: playlist.id})}>
            <Cover artId={playlist.artId} size={400} name={playlist.name} />
            <span className="name">{playlist.name}</span>
          </button>
          {playlist.songCount !== undefined && <span className="detail">{countSongs(playlist.songCount)}</span>}
        </li>
      ))}
    </ul>
  );
}

export const countSongs = (n: number): string => (n === 1 ? '1 song' : `${n} songs`);


/** Longer than a double-click takes, so that one never shows the hint. */
const HINT_MS = 450;

export function SongList(p: {songs: Song[]; context: PlayContext}): JSX.Element {
  const app = useApp();
  const {queue, index} = usePlayer();
  const playingId = queue[index]?.song.id;
  const hint = useRef(0);
  /** The first click already played it, so the second has nothing to do. */
  const played = useRef(false);
  useEffect(() => () => clearTimeout(hint.current), []);

  const play = (at: number): void => app.player.play(p.songs, {context: p.context, startIndex: at});
  const openMenu = (at: number): void =>
    app.view.set({menu: 'song', menuSong: p.songs[at], menuPlay: () => play(at)});

  /** While music plays, one click must never take it away. */
  const click = (at: number, clicks: number): void => {
    clearTimeout(hint.current);
    if (clicks >= 2) {
      if (!played.current) play(at);
      played.current = true;
      return;
    }
    played.current = !isPlaying(app.player);
    if (played.current) play(at);
    // Enter, a controller and a remote cannot double-click: they get the choices.
    else if (clicks === 0) openMenu(at);
    else {
      hint.current = window.setTimeout(() => app.notify('Double-click to play it now, or use Add to queue.'), HINT_MS);
    }
  };

  return (
    <ol className="songs">
      {p.songs.map((song, i) => (
        <li
          // A playlist may hold the same song twice.
          key={`${i}-${song.id}`}
          aria-current={song.id === playingId ? 'true' : undefined}
          onContextMenu={(e) => {
            e.preventDefault();
            openMenu(i);
          }}
        >
          <button type="button" onClick={(e) => click(i, e.detail)}>
            {song.title}
          </button>
          <ArtistName id={song.artistId} name={song.artist} />
          <span className="detail">{song.album}</span>
          <button
            type="button"
            className="add"
            aria-label={`Add to queue: ${song.title}`}
            onClick={() => addToQueue(app, [song], song.title)}
          >
            Add to queue
          </button>
          <span className="time">{clock(song.durationMs)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Play, Shuffle and Add to queue for a whole album or playlist. */
export function PlayButtons(p: {songs: Song[]; context: PlayContext}): JSX.Element {
  const app = useApp();
  const {player} = app;
  const none = p.songs.length === 0;
  return (
    <div className="actions">
      <button type="button" disabled={none} onClick={() => player.play(p.songs, {context: p.context})}>
        Play
      </button>
      <button type="button" disabled={none} onClick={() => player.play(p.songs, {context: p.context, shuffle: true})}>
        Shuffle
      </button>
      <button type="button" disabled={none} onClick={() => addToQueue(app, p.songs, countSongs(p.songs.length))}>
        Add to queue
      </button>
      <button type="button" disabled={none} onClick={() => askPlaylist(app, p.songs)}>
        Add to playlist
      </button>
    </div>
  );
}
