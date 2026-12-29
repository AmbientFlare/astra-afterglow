import {IDBFactory} from 'fake-indexeddb';
import {vi} from 'vitest';
import {createApp, type App, type AppDeps} from '../src/app/app';
import type {MusicServer, Servers} from '../src/shared';
import {createSilentEngine} from '../src/sound/silentEngine';
import {openBlobs} from '../src/store/blobs';
import {fakeKv, fakeServer, found, profile} from './fakes';

export async function fakeApp(o: {server?: MusicServer; servers?: Partial<Servers>; signedIn?: boolean; allow?: boolean; scan?: AppDeps['scan']; lyrics?: AppDeps['lyrics']} = {}): Promise<App> {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const servers: Servers = {
    detect: async () => ({ok: true, servers: [found]}),
    signIn: async () => profile,
    quickConnect: async () => ({code: '123456', done: Promise.resolve(profile), cancel() {}}),
    open: () => o.server ?? fakeServer(),
    ...o.servers,
  };
  const app = await createApp({
    kv: fakeKv(), servers, engine: createSilentEngine(() => true),
    access: {request: async () => o.allow ?? true}, blobs: await openBlobs(), scan: o.scan, lyrics: o.lyrics,
  });
  if (o.signedIn !== false) await app.signedIn(profile);
  return app;
}
