import type {Task} from './shapeWorker';

export type Ask = (task: (id: number) => Task, give: Transferable[]) => Promise<unknown>;

/**
 * The thread that studies songs. It is closed whenever it has nothing to do: a whole song without
 * compression is up to 200 MB, and only that gives the memory back at once.
 */
export function askWorker(): Ask {
  let worker: Worker | null = null;
  const waiting = new Map<number, {done(answer: unknown): void; fail(): void}>();
  let last = 0;
  const close = (): void => {
    worker?.terminate();
    worker = null;
  };
  const start = (): Worker => {
    const made = new Worker(new URL('./shapeWorker.ts', import.meta.url), {type: 'module'});
    made.onmessage = (e: MessageEvent<{id: number; answer: unknown}>) => {
      const one = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (waiting.size === 0) close();
      one?.done(e.data.answer);
    };
    made.onerror = () => {
      const all = [...waiting.values()];
      waiting.clear();
      close();
      for (const one of all) one.fail();
    };
    return made;
  };
  return (task, give) => {
    const id = ++last;
    return new Promise((done, fail) => {
      waiting.set(id, {done, fail: () => fail(new Error('the song could not be studied'))});
      (worker ??= start()).postMessage(task(id), give);
    });
  };
}
