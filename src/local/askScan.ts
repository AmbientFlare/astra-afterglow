import type {Batch, ScanEnd} from './scan';
import type {ScanNews, ScanTask} from './scanWorker';

/** Looks through a folder on a thread of its own, which is gone afterwards. */
export function askScan(task: ScanTask, on: (batch: Batch) => Promise<void>): Promise<ScanEnd> {
  const worker = new Worker(new URL('./scanWorker.ts', import.meta.url), {type: 'module'});
  return new Promise<ScanEnd>((resolve, reject) => {
    // Batches are stored one after the other, and all of them before the end.
    let line: Promise<void> = Promise.resolve();
    worker.onerror = (e) => reject(new Error(e.message));
    worker.onmessage = (e: MessageEvent<ScanNews>) => {
      const news = e.data;
      if ('batch' in news) line = line.then(() => on(news.batch));
      else if ('end' in news) line.then(() => resolve(news.end), reject);
      else reject(new Error(news.error));
      line.catch(reject);
    };
    worker.postMessage(task);
  }).finally(() => worker.terminate());
}
