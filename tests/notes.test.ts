import {IDBFactory} from 'fake-indexeddb';
import {expect, test, vi} from 'vitest';
import {openBlobs} from '../src/store/blobs';
import {openNotes} from '../src/store/notes';

test('moves the old notes over, once, and keeps new ones in the database', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const blobs = await openBlobs();
  localStorage.setItem('login', 'old');
  const first = await openNotes(blobs, localStorage);
  expect([first.getItem('login'), localStorage.length]).toEqual(['old', 0]);
  first.setItem('queue', 'q');
  first.removeItem('login');
  await vi.waitFor(async () => expect(await blobs.keys('notes')).toEqual(['queue']));
  const again = await openNotes(blobs, localStorage);
  expect([again.getItem('queue'), again.getItem('login')]).toEqual(['q', null]);
});
