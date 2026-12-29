// @vitest-environment node
import {beforeEach, expect, test, vi} from 'vitest';
import {createSongFiles, REFUSED} from '../src/sound/files';

const url = 'http://music.test/a';
const sound = (): Response => new Response(new Uint8Array([1, 2]), {headers: {'content-type': 'audio/mpeg'}});
beforeEach(() => {
  let n = 0;
  URL.createObjectURL = () => `blob:${n++}`;
  URL.revokeObjectURL = () => undefined;
});

test('fetches the first song now and the rest one at a time', async () => {
  const asked: string[] = [];
  const get = (async (at: string) => {
    asked.push(at);
    return sound();
  }) as unknown as typeof fetch;
  const files = createSongFiles({kept: async () => undefined, get});
  files.want([{url}, {url: 'b'}, {url: 'c'}], []);
  expect(asked).toEqual([url]);
  await vi.waitFor(() => expect(files.look('c')?.src).toMatch(/^blob:/));
});

test('a refusal is final, also when it looks like a normal reply', async () => {
  const no = '{"subsonic-response":{"status":"failed","error":{"code":40}}}';
  for (const reply of [new Response('', {status: 401}), new Response(no, {headers: {'content-type': 'application/json'}})]) {
    const files = createSongFiles({kept: async () => undefined, get: (async () => reply) as unknown as typeof fetch});
    files.want([{url}], []);
    await vi.waitFor(() => expect(files.look(url)?.error).toBe(REFUSED));
  }
});

test('a saved song never touches the internet', async () => {
  const get = vi.fn();
  const files = createSongFiles({kept: async () => new Blob(['x']), get});
  files.want([{url: 'saved:s/1'}], []);
  await vi.waitFor(() => expect(files.look('saved:s/1')?.src).toMatch(/^blob:/));
  expect(get).not.toHaveBeenCalled();
});
