import {afterEach, expect, test, vi} from 'vitest';
import {askWorker} from '../src/sound/askWorker';

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: (e: {data: unknown}) => void = () => undefined;
  onerror: () => void = () => undefined;
  closed = false;
  got: {id: number}[] = [];
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: {id: number}): void {
    this.got.push(m);
  }
  terminate(): void {
    this.closed = true;
  }
}
afterEach(() => {
  vi.unstubAllGlobals();
  FakeWorker.all = [];
});
const sound = (id: number) => ({id, sound: []});

test('the thread is closed when nothing is left to do, and started again when needed', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const ask = askWorker();
  expect(FakeWorker.all).toEqual([]);
  const [one, two] = [ask(sound, []), ask(sound, [])];
  const [worker] = FakeWorker.all;
  worker.onmessage({data: {id: worker.got[0].id, answer: 'a'}});
  expect(await one).toBe('a');
  expect(worker.closed).toBe(false);
  worker.onmessage({data: {id: worker.got[1].id, answer: 'b'}});
  expect(await two).toBe('b');
  expect(worker.closed).toBe(true);
  void ask(sound, []);
  expect(FakeWorker.all.length).toBe(2);
});

test('when it breaks, everyone waiting hears it, and the next song gets a new thread', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const ask = askWorker();
  const one = ask(sound, []);
  FakeWorker.all[0].onerror();
  await expect(one).rejects.toThrow('could not be studied');
  void ask(sound, []);
  expect(FakeWorker.all.length).toBe(2);
});
