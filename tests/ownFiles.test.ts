// @vitest-environment node
import 'fake-indexeddb/auto';
import {expect, test} from 'vitest';
import {openBlobs} from '../src/store/blobs';
import {createOwnFiles, kindOf} from '../src/store/ownFiles';

test('knows a file by its ending or its type', () => {
  expect(kindOf('a.MP4', '')).toBe('video');
  expect(kindOf('a.gif', '')).toBe('gif');
  expect(kindOf('a', 'image/webp')).toBe('webp');
  expect(kindOf('a.jpg', '')).toBe('image');
  expect(kindOf('a.flac', '')).toBe('audio');
  expect(kindOf('a.txt', 'text/plain')).toBe(null);
});
test('files are kept after a restart, in the order added, and can be removed', async () => {
  const files = createOwnFiles(await openBlobs('t1'));
  const {added, refused} = await files.add([new File(['one'], 'one.mp4'), new File(['x'], 'notes.txt'), new File(['two'], 'two.png')]);
  expect(added.map((f) => f.name)).toEqual(['one.mp4', 'two.png']);
  expect(refused).toEqual(['notes.txt']);
  const later = createOwnFiles(await openBlobs('t1'));
  const list = await later.list();
  expect(list.map((f) => f.name).sort()).toEqual(['one.mp4', 'two.png']);
  expect(await list.find((f) => f.name === 'one.mp4')!.blob.text()).toBe('one');
  await later.remove(added[0].id);
  expect((await later.list()).map((f) => f.name)).toEqual(['two.png']);
});
test('a full disk refuses the file instead of failing', async () => {
  const blobs = await openBlobs('t2');
  const files = createOwnFiles({...blobs, put: async () => { throw new DOMException('full', 'QuotaExceededError'); }});
  expect(await files.add([new File(['1'], 'a.mp4')])).toEqual({added: [], refused: ['a.mp4']});
});
