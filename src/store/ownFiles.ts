import type {FileKind, OwnFile} from '../contracts';
import type {Blobs} from './blobs';

const VIDEO = ['mp4', 'm4v', 'webm', 'mov', 'mkv', 'ogv'];
const PICTURE = ['jpg', 'jpeg', 'png', 'avif', 'bmp', 'jfif'];
const AUDIO = ['mp3', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wav'];

/** What a picked file is, by its ending; the type string is the fallback. */
export function kindOf(name: string, type: string): FileKind | null {
  const dot = name.lastIndexOf('.');
  const ext = dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
  if (ext === 'gif') return 'gif';
  if (ext === 'webp') return 'webp';
  if (VIDEO.includes(ext)) return 'video';
  if (PICTURE.includes(ext)) return 'image';
  if (AUDIO.includes(ext)) return 'audio';
  const t = type.toLowerCase();
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t === 'image/gif') return 'gif';
  if (t === 'image/webp') return 'webp';
  if (t.startsWith('image/')) return 'image';
  return null;
}

export interface OwnFiles {
  /** Files we cannot place are refused, not failed: the call always resolves. */
  add(files: File[], folder?: string): Promise<{added: OwnFile[]; refused: string[]}>;
  /** '' takes it out of its folder. */
  move(id: string, folder: string): Promise<void>;
  /** Oldest first. */
  list(): Promise<OwnFile[]>;
  remove(id: string): Promise<void>;
}

export function createOwnFiles(blobs: Blobs): OwnFiles {
  return {
    async add(files: File[], folder = ''): Promise<{added: OwnFile[]; refused: string[]}> {
      const added: OwnFile[] = [];
      const refused: string[] = [];
      for (const file of files) {
        const kind = kindOf(file.name, file.type);
        if (kind === null) {
          refused.push(file.name);
          continue;
        }
        const own: OwnFile = {id: crypto.randomUUID(), name: file.name, kind, blob: file, addedAt: Date.now(), folder};
        try {
          await blobs.put('files', own.id, own);
          added.push(own);
        } catch {
          refused.push(file.name);
        }
      }
      return {added, refused};
    },
    async list(): Promise<OwnFile[]> {
      const all = await blobs.all<OwnFile>('files');
      return all.sort((a, b) => a.addedAt - b.addedAt || (a.id < b.id ? -1 : 1));
    },
    async move(id: string, folder: string): Promise<void> {
      const file = await blobs.get<OwnFile>('files', id);
      if (file !== undefined) await blobs.put('files', id, {...file, folder});
    },
    async remove(id: string): Promise<void> {
      await blobs.remove('files', id);
    },
  };
}