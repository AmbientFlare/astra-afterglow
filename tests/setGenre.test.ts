import {MediaBrowserServer} from '@tv/servers/mediaBrowser';
import {afterEach, expect, test, vi} from 'vitest';
import type {ServerProfile} from '../src/shared';
import {profile} from './fakes';

const item = {Id: 's1', Name: 'Song', Overview: 'keep me', Tags: ['mine'], Genres: [] as string[], GenreItems: []};
afterEach(() => vi.unstubAllGlobals());

function open(kind: ServerProfile['kind'], raw: object) {
  const sent: {url: string; body: unknown}[] = [];
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      sent.push({url: String(url), body: JSON.parse(String(init.body))});
      return new Response(null, {status: 204});
    }
    return new Response(JSON.stringify(raw), {status: 200, headers: {'Content-Type': 'application/json'}});
  });
  const server = new MediaBrowserServer({...profile, kind, userId: 'u1', secret: {type: 'token', token: 'made-up'}});
  return {server, sent};
}

test.each([
  ['jellyfin', {Genres: ['Folk']}],
  ['emby', {GenreItems: [{Name: 'Folk'}]}],
] as const)('%s gets the whole song back with only the genre changed', async (kind, genre) => {
  const {server, sent} = open(kind, item);
  expect(await server.setGenre('s1', 'Folk')).toBe(true);
  expect(sent).toHaveLength(1);
  expect(sent[0]?.url).toContain('/Items/s1');
  expect(sent[0]?.body).toEqual({...item, ...genre});
});

test('a genre that is already there is never replaced', async () => {
  const {server, sent} = open('jellyfin', {...item, Genres: ['Jazz']});
  expect(await server.setGenre('s1', 'Folk')).toBe(false);
  expect(sent).toHaveLength(0);
});

test.each([true, false])('only a login that manages the server may save genres (%s)', async (IsAdministrator) => {
  const {server} = open('jellyfin', {Policy: {IsAdministrator}});
  expect(await server.canSetGenre()).toBe(IsAdministrator);
});
