import {levelsIn, levelsOf, scan, type Batch, type PathFile, type ScanEnd} from './scan';

export type ScanTask = {folder: string; from: FileSystemDirectoryHandle | PathFile[]; known: Map<string, string>; arts: Set<string>};
export type ScanNews = {batch: Batch} | {end: ScanEnd} | {error: string};

const COVER_SIZE = 600;

async function shrink(picture: Blob): Promise<Blob | null> {
  const image = await createImageBitmap(picture);
  const by = Math.min(1, COVER_SIZE / Math.max(image.width, image.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * by)), Math.max(1, Math.round(image.height * by)));
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.convertToBlob({type: 'image/jpeg', quality: 0.85});
}

// Its own thread, so that music and visuals go on while thousands of files are read.
self.onmessage = (e: MessageEvent<ScanTask>): void => {
  const {folder, from, known, arts} = e.data;
  const send = (news: ScanNews): void => self.postMessage(news);
  scan({
    folder, known, arts, shrink,
    levels: Array.isArray(from) ? levelsIn(from) : levelsOf(from),
    emit: (batch) => send({batch}),
  }).then(
    (end) => send({end}),
    (error: unknown) => send({error: String(error)}),
  );
};
