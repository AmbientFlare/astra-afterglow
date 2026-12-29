import type {Servers} from '../core/types';
import {detect} from './detect';
import {
  MediaBrowserServer,
  signInMediaBrowser,
  startQuickConnect,
} from './mediaBrowser';
import {SubsonicServer, signInSubsonic} from './subsonic';

export const servers: Servers = {
  detect,
  signIn: (server, creds) =>
    server.kind === 'subsonic'
      ? signInSubsonic(server, creds)
      : signInMediaBrowser(server, creds),
  quickConnect: startQuickConnect,
  open: (profile) =>
    profile.kind === 'subsonic'
      ? new SubsonicServer(profile)
      : new MediaBrowserServer(profile),
};
