/** What a music file says about itself. */
export interface Tags {
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  genres?: string[];
  year?: number;
  track?: number;
  disc?: number;
  /** The file says its songs are by different people. */
  mixed?: boolean;
  durationMs?: number;
  codec?: string;
  channels?: number;
  trackDb?: number;
  albumDb?: number;
  trackPeak?: number;
  albumPeak?: number;
  picture?: Blob;
}

/** Tags longer than this are damaged. */
export const MOST_BYTES = 32 * 1024 * 1024;

export async function read(file: Blob, from: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.slice(from, from + length).arrayBuffer());
}

export const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
export const letters = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));

const decoder = (name: string) => {
  const d = new TextDecoder(name);
  return (b: Uint8Array): string => d.decode(b);
};
export const utf8 = decoder('utf-8');
export const latin = decoder('windows-1252');
export const utf16le = decoder('utf-16le');
export const utf16be = decoder('utf-16be');

const numberIn = (text: string): number | undefined => {
  const n = parseInt(text, 10);
  return n > 0 ? n : undefined;
};
const decimalIn = (text: string): number | undefined => {
  const n = parseFloat(text.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

/** Puts one named text in its place. The names are the ones FLAC and Ogg use. */
export function put(tags: Tags, name: string, text: string): void {
  const value = text.replaceAll('\0', '').trim();
  if (value === '') return;
  switch (name.toUpperCase()) {
    case 'TITLE': tags.title ??= value; break;
    case 'ARTIST': tags.artist = tags.artist === undefined ? value : `${tags.artist}, ${value}`; break;
    case 'ALBUMARTIST':
    case 'ALBUM ARTIST': tags.albumArtist ??= value; break;
    case 'ALBUM': tags.album ??= value; break;
    case 'GENRE':
      for (const one of value.split(/\s*;\s*/)) if (one !== '') (tags.genres ??= []).push(one);
      break;
    case 'DATE':
    case 'YEAR': tags.year ??= numberIn(/\d{4}/.exec(value)?.[0] ?? ''); break;
    case 'TRACKNUMBER': tags.track ??= numberIn(value); break;
    case 'DISCNUMBER': tags.disc ??= numberIn(value); break;
    case 'COMPILATION': tags.mixed ??= value === '1'; break;
    case 'REPLAYGAIN_TRACK_GAIN': tags.trackDb ??= decimalIn(value); break;
    case 'REPLAYGAIN_ALBUM_GAIN': tags.albumDb ??= decimalIn(value); break;
    case 'REPLAYGAIN_TRACK_PEAK': tags.trackPeak ??= decimalIn(value); break;
    case 'REPLAYGAIN_ALBUM_PEAK': tags.albumPeak ??= decimalIn(value); break;
  }
}
