import type {JSX} from 'react';
import type {AppRoute} from '../contracts';
import {AlbumPage} from './pages/Album';
import {AlbumsPage} from './pages/Albums';
import {ArtistPage} from './pages/Artist';
import {ArtistsPage} from './pages/Artists';
import {GenresPage} from './pages/Genres';
import {HomePage} from './pages/Home';
import {ImportPlaylistPage} from './pages/ImportPlaylist';
import {PlaylistPage} from './pages/Playlist';
import {PlaylistsPage} from './pages/Playlists';
import {SearchPage} from './pages/Search';
import {SongsPage} from './pages/Songs';
import {TagsPage} from './pages/Tags';
import {EventPage} from './EventPage';
import {PlayerPage} from './PlayerPage';
import {SettingsPage} from './SettingsPage';
import {SignIn} from './SignIn';

export function Page(p: {route: AppRoute}): JSX.Element {
  const {route} = p;
  switch (route.name) {
    case 'home':
      return <HomePage />;
    case 'albums':
      return <AlbumsPage favorite={route.favorite} genre={route.genre} />;
    case 'album':
      return <AlbumPage id={route.id} />;
    case 'artists':
      return <ArtistsPage />;
    case 'artist':
      return <ArtistPage id={route.id} />;
    case 'songs':
      return <SongsPage favorite={route.favorite} genre={route.genre} />;
    case 'playlists':
      return <PlaylistsPage />;
    case 'playlist':
      return <PlaylistPage id={route.id} />;
    case 'importPlaylist':
      return <ImportPlaylistPage />;
    case 'genres':
      return <GenresPage />;
    case 'search':
      return <SearchPage />;
    case 'addServer':
      return <SignIn />;
    case 'player':
      return <PlayerPage />;
    case 'settings':
    case 'pickLook':
      return <SettingsPage />;
    case 'tags':
      return <TagsPage />;
    case 'event':
      return <EventPage />;
  }
}
