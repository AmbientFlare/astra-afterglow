import type {OwnFile} from '../contracts';
import type {Blobs} from '../store/blobs';
import {gifFrames, webpFrames, type Animation} from './frames';

/** A picture or clip that is open and can be drawn. */
export interface Art {
  w: number;
  h: number;
  src: CanvasImageSource;
  /** How long a clip is, in seconds. 0 for a still picture. */
  length: number;
  /** For clips: true when there is a new image to draw. */
  fresh: (() => boolean) | null;
  stop(): void;
}
/** Finds the file behind an address: one of the person's own, a saved cover, or one on the server. */
export type FindArt = (address: string) => Promise<{blob: Blob; kind: OwnFile['kind']}>;

export const OWN = 'file:';
const SAVED = 'saved-art:';

export function createFindArt(blobs: Blobs, get: typeof fetch = (...args) => fetch(...args)): FindArt {
  return async (address) => {
    if (address.startsWith(OWN)) {
      const file = await blobs.get<OwnFile>('files', address.slice(OWN.length));
      if (file === undefined) throw new Error('gone');
      return file;
    }
    if (address.startsWith(SAVED)) {
      const blob = await blobs.get<Blob>('art', address.slice(SAVED.length));
      if (blob === undefined) throw new Error('gone');
      return {blob, kind: 'image'};
    }
    const res = await get(address, {credentials: 'omit'});
    if (!res.ok) throw new Error('no picture');
    return {blob: await res.blob(), kind: 'image'};
  };
}

const frameMs = (ms: number): number => (ms > 10 ? ms : 100);
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function flipbook(a: Animation): Promise<Art> {
  const canvas = document.createElement('canvas');
  canvas.width = a.w;
  canvas.height = a.h;
  const paint = canvas.getContext('2d')!;
  let on = true;
  let dirty = false;
  const draw = async (i: number): Promise<() => void> => {
    const f = a.frames[i];
    const image = await createImageBitmap(f.blob);
    return () => {
      const last = a.frames[i - 1];
      if (i === 0) paint.clearRect(0, 0, a.w, a.h);
      else if (last.wipe) paint.clearRect(last.x, last.y, last.w, last.h);
      if (!f.over) paint.clearRect(f.x, f.y, f.w, f.h);
      paint.drawImage(image, f.full ? 0 : f.x, f.full ? 0 : f.y);
      image.close();
      dirty = true;
    };
  };
  (await draw(0))();
  void (async () => {
    let due = performance.now();
    for (let i = 1; on; i++) {
      due += frameMs(a.frames[(i - 1) % a.frames.length].ms);
      const show = await draw(i % a.frames.length);
      const early = due - performance.now();
      if (early > 0) await wait(early);
      else if (early < -500) due = performance.now();
      if (on) show();
    }
  })().catch(() => undefined);
  return {
    w: a.w,
    h: a.h,
    src: canvas,
    length: a.frames.reduce((sum, f) => sum + frameMs(f.ms), 0) / 1000,
    fresh() {
      const was = dirty;
      dirty = false;
      return was;
    },
    stop() {
      on = false;
    },
  };
}

async function openVideo(url: string): Promise<Art> {
  const v = document.createElement('video');
  // Clips never add sound of their own.
  v.muted = v.loop = v.playsInline = true;
  v.preload = 'auto';
  const stop = (): void => {
    v.pause();
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  };
  try {
    await new Promise<void>((done, no) => {
      v.onloadeddata = () => done();
      v.onerror = () => no(new Error('format'));
      setTimeout(() => no(new Error('slow')), 8000);
      v.src = url;
    });
    if (v.videoWidth === 0) throw new Error('no picture');
    if (v.duration > 20 && Number.isFinite(v.duration)) v.currentTime = Math.random() * (v.duration - 12);
    await v.play();
  } catch (e) {
    stop();
    throw e;
  }
  return {
    w: v.videoWidth, h: v.videoHeight, src: v, length: v.duration,
    fresh: () => v.readyState > 1 && !v.seeking,
    stop,
  };
}

export async function openArt(address: string, find: FindArt): Promise<Art> {
  const {blob, kind} = await find(address);
  if (kind === 'webp' || kind === 'gif') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const moving = kind === 'webp' ? webpFrames(bytes) : gifFrames(bytes);
    if (moving !== null) return flipbook(moving);
  }
  if (kind === 'video') return openVideo(URL.createObjectURL(blob));
  const image = await createImageBitmap(blob);
  return {w: image.width, h: image.height, src: image, length: 0, fresh: null, stop: () => image.close()};
}
