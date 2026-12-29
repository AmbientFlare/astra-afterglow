import {IDBFactory} from 'fake-indexeddb';
import {expect, it, vi} from 'vitest';
import type {SongShape} from '../src/sound/shape';
import {createShapes} from '../src/sound/shapes';
import {openBlobs} from '../src/store/blobs';
import {createSavedShapes, shapeKey} from '../src/store/savedShapes';

const shape: SongShape = {startMs: 0, endMs: 9000, gaps: [], first: null, last: null};

it('listens to a song once, and remembers it after a restart', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const blobs = await openBlobs();
  const study = vi.fn(async (_src: string, known?: SongShape) => ({shape: known ?? shape, exact: 'x'}));
  for (const known of [undefined, shape]) {
    const shapes = createShapes(study, createSavedShapes(blobs));
    await vi.waitFor(() => expect(shapes.look('http://a/stream?id=1&t=x', 'blob:1')).toEqual(shape));
    await vi.waitFor(() => expect(shapes.exact('http://a/stream?id=1&t=x')).toBe('x'));
    expect(study).toHaveBeenLastCalledWith('blob:1', known);
    await vi.waitFor(async () => expect(await blobs.keys('shapes')).toHaveLength(1));
  }
});

it('keeps no login, and tells songs apart', async () => {
  const key = await shapeKey('http://a/stream?id=1&u=me&t=abc&s=salt');
  expect(key).toMatch(/^[0-9a-f]{32}$/);
  expect(await shapeKey('http://a/stream?id=1&u=me&t=other&s=new')).toBe(key);
  expect(await shapeKey('http://a/stream?id=2&u=me&t=abc&s=salt')).not.toBe(key);
  expect(await shapeKey('local:f/a?b.mp3')).not.toBe(await shapeKey('local:f/a?c.mp3'));
});
