import {createContext, useContext, useSyncExternalStore} from 'react';
import type {MusicServer, PlayerState} from '../shared';
import {useStore} from '../store/useStore';
import type {App} from './app';

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (app === null) {
    throw new Error('AppContext is missing.');
  }
  return app;
}

/** Re-renders when the player changes. The position is not part of this. */
export function usePlayer(): PlayerState {
  const {player} = useApp();
  return useSyncExternalStore(player.subscribe, player.getState);
}

/** The signed-in server. Only for screens that show after sign-in. */
export function useServer(): MusicServer {
  const {server} = useStore(useApp().view);
  if (server === null) {
    throw new Error('Not signed in.');
  }
  return server;
}
