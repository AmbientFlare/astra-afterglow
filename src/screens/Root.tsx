import {useEffect, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import type {AppRoute} from '../contracts';
import {useStore} from '../store/useStore';
import {AddToPlaylistDialog} from './AddToPlaylist';
import {FolderBanner} from './MusicFolders';
import {HelpDialog, VisualMenu} from './Menus';
import {NowPlayingBar} from './NowPlayingBar';
import {Page} from './Page';
import {Cover} from './parts';
import {QueuePanel} from './QueuePanel';
import {SignIn} from './SignIn';
import {SongMenu} from './SongMenu';
import {SongPicturesDialog} from './SongPictures';

const NAV: Array<{label: string; route: AppRoute}> = [
  {label: 'Home', route: {name: 'home'}},
  {label: 'Albums', route: {name: 'albums'}},
  {label: 'Artists', route: {name: 'artists'}},
  {label: 'Songs', route: {name: 'songs'}},
  {label: 'Playlists', route: {name: 'playlists'}},
  {label: 'Genres', route: {name: 'genres'}},
  {label: 'Search', route: {name: 'search'}},
  {label: 'Psychedelic DJ', route: {name: 'event'}},
  {label: 'Settings', route: {name: 'settings'}},
];

/** Pages that show the library itself, so they start over when it changes. */
const LISTS = ['home', 'albums', 'artists', 'songs', 'genres'];

export const NOTICE_MS = 6000;

export function Root(): JSX.Element {
  const app = useApp();
  const {server, stack, menu, libraryAt} = useStore(app.view);
  const {homeLook, playerLook} = useStore(app.settings);
  if (server === null) {
    return <SignIn />;
  }
  const route = stack[stack.length - 1];
  const onPlayer = route.name === 'player';
  // The DJ page has its own song buttons.
  const bar = !onPlayer && route.name !== 'event';
  return (
    <div className="app" data-look={onPlayer ? playerLook : homeLook} data-page={route.name}>
      {!onPlayer && <Backdrop />}
      {!onPlayer && <Navigation route={route} />}
      <main>
        {!onPlayer && server.profile.kind === 'local' && <FolderBanner />}
        {/* A new key starts each screen fresh, even one of the same kind. */}
        <Page key={`${stack.length} ${LISTS.includes(route.name) ? libraryAt : ''} ${JSON.stringify(route)}`} route={route} />
      </main>
      {bar && <NowPlayingBar />}
      {menu === 'song' && <SongMenu />}
      {menu === 'visual' && <VisualMenu />}
      {menu === 'help' && <HelpDialog />}
      {menu === 'songPictures' && <SongPicturesDialog />}
      {menu === 'addToPlaylist' && <AddToPlaylistDialog />}
      {menu === 'queue' && <QueuePanel />}
      <Notice />
    </div>
  );
}

/** The playing album's cover, blurred, behind the big look. */
function Backdrop(): JSX.Element | null {
  const {queue, index} = usePlayer();
  const song = queue[index]?.song;
  if (song === undefined) {
    return null;
  }
  return (
    <div className="backdrop" aria-hidden="true">
      <Cover artId={song.artId} size={200} name="" />
    </div>
  );
}

function Navigation(p: {route: AppRoute}): JSX.Element {
  const app = useApp();
  return (
    <nav>
      {NAV.map(({label, route}) => (
        <button
          key={label}
          type="button"
          aria-current={p.route.name === route.name ? 'page' : undefined}
          onClick={() => {
            if (route.name === 'home') {
              app.view.set({stack: [route], menu: null});
            } else {
              app.go(route);
            }
          }}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

function Notice(): JSX.Element | null {
  const app = useApp();
  const {notice} = useStore(app.view);
  useEffect(() => {
    if (notice === '') return;
    const timer = setTimeout(() => app.view.set({notice: ''}), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [app, notice]);
  if (notice === '') {
    return null;
  }
  return (
    <p className="notice" role="status">
      {notice}
    </p>
  );
}
