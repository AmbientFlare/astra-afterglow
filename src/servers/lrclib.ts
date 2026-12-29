import type {LyricLine, Song} from '../shared';

const HOME = 'https://lrclib.net/api';
const NAME = 'Astra Afterglow';
/** A recording this much longer or shorter still has its lines in the right places. */
const CLOSE_SEC = 3;
/** Two versions further apart than this are not in time with the same recording. */
const APART_MS = 500;
const WAIT_MS = 10_000;
const KEEP = 100;

/** A line, and when each of its words is sung, for the songs where somebody worked that out. */
export interface WordLine extends LyricLine {
  words?: Array<{atMs: number; text: string}>;
}

export type FindLyrics = (song: Song) => Promise<WordLine[]>;

interface Found {
  duration?: number;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  lyricsfile?: string | null;
}

/** Lines like `[01:02.38]Words`. A line that comes back later can have several times. */
export function readTimed(text: string): LyricLine[] {
  const lines: Array<{atMs: number; text: string}> = [];
  for (const row of text.split(/\r?\n/)) {
    const times = /^(?:\s*\[\d+:\d+(?:[.:]\d+)?\])+/.exec(row)?.[0];
    if (times === undefined) continue;
    const words = row.slice(times.length).replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').trim();
    for (const [, min, sec, part] of times.matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) {
      const atMs = Math.round((Number(min) * 60 + Number(`${sec}.${part ?? 0}`)) * 1000);
      lines.push({atMs, text: words === '' ? '♪' : words});
    }
  }
  return lines.sort((a, b) => a.atMs - b.atMs);
}

/** One piece of text as YAML writes it. */
function plainText(raw: string): string {
  if (raw.startsWith("'")) return raw.slice(1, -1).replaceAll("''", "'");
  if (!raw.startsWith('"')) return raw;
  try {
    return String(JSON.parse(raw));
  } catch {
    return raw.slice(1, -1);
  }
}

/** The part of LRCLIB's own file format (YAML) that says when each word is sung. */
export function readWords(file: string): WordLine[] {
  const lines: Array<{atMs: number; text: string; words: Array<{atMs: number; text: string}>}> = [];
  let depth = -1;
  let last: {atMs: number; text: string} | undefined;
  let inside = false;
  for (const row of file.split(/\r?\n/)) {
    if (/^\w+:/.test(row)) inside = row.startsWith('lines:');
    if (!inside) continue;
    const text = /^( *)- text: (.*)$/.exec(row);
    const start = /^ *start_ms: (\d+)/.exec(row);
    if (text !== null) {
      // The first text is a line; what stands deeper is a word of it.
      if (depth < 0) depth = text[1].length;
      last = {atMs: NaN, text: plainText(text[2])};
      if (text[1].length > depth) lines.at(-1)?.words.push(last);
      else lines.push(Object.assign(last, {words: []}));
    } else if (start !== null && last !== undefined && Number.isNaN(last.atMs)) {
      last.atMs = Number(start[1]);
    }
  }
  // A line with a word that has no time is better shown as a whole.
  return lines.filter((line) => line.words.length > 0 && [line, ...line.words].every((one) => !Number.isNaN(one.atMs)));
}

export const isTimed = (lines: WordLine[]): boolean => lines.some((line) => line.atMs !== undefined);
export const hasWords = (lines: WordLine[]): boolean => lines.some((line) => line.words !== undefined);

/** Whether the same lines are sung at the same moments, so that both fit the same recording. */
export function runAlong(one: LyricLine[], other: LyricLine[]): boolean {
  const simple = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const times = new Map<string, number[]>();
  for (const {atMs, text} of other) {
    if (atMs !== undefined && simple(text) !== '') times.set(simple(text), [...(times.get(simple(text)) ?? []), atMs]);
  }
  const apart = one.flatMap(({atMs, text}) => {
    const near = times.get(simple(text));
    return atMs === undefined || near === undefined ? [] : [Math.min(...near.map((at) => Math.abs(at - atMs)))];
  });
  const sung = one.filter(({text}) => simple(text) !== '').length;
  return apart.length > 0 && apart.length >= sung / 2 && apart.sort((a, b) => a - b)[apart.length >> 1] <= APART_MS;
}

function linesOf(found: Found | undefined): WordLine[] {
  const timed = readTimed(found?.syncedLyrics ?? '');
  const worded = readWords(found?.lyricsfile ?? '');
  if (timed.length === 0 && worded.length > 0) return worded;
  if (timed.length > 0) {
    return timed.map((line) => {
      const same = worded.find((one) => Math.abs(one.atMs! - line.atMs!) <= 20 && one.text.trim() === line.text);
      return same === undefined ? line : {...line, words: same.words};
    });
  }
  const plain = found?.plainLyrics?.trim() ?? '';
  return plain === '' ? [] : plain.split(/\r?\n/).map((text) => ({text}));
}

/** LRCLIB, a free collection of lyrics. It hears the names and the length of the song, and nothing else. */
export function createLrclib(deps: {get?: typeof fetch; now?(): number} = {}): FindLyrics {
  const get: typeof fetch = deps.get ?? ((...args) => fetch(...args));
  const now = deps.now ?? Date.now;
  const known = new Map<string, WordLine[]>();
  let quietUntil = 0;

  async function ask(path: string, about: Record<string, string>): Promise<unknown> {
    if (now() < quietUntil) throw new Error('LRCLIB asked for a pause');
    const answer = await get(`${HOME}/${path}?${new URLSearchParams(about)}`, {
      headers: {'Lrclib-Client': NAME},
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (answer.status === 404) return undefined;
    if (answer.ok) return answer.json();
    if (answer.status === 429 || answer.status === 503) {
      quietUntil = now() + (Number(answer.headers.get('Retry-After')) || 60) * 1000;
    }
    throw new Error(`LRCLIB answered ${answer.status}`);
  }

  async function look(song: Song): Promise<WordLine[]> {
    const sec = Math.round(song.durationMs / 1000);
    const names = {track_name: song.title, artist_name: song.artist};
    const exact = (await ask('get', {
      ...names,
      ...(song.album === '' ? {} : {album_name: song.album}),
      ...(sec > 0 ? {duration: String(sec)} : {}),
    })) as Found | undefined;
    const first = linesOf(exact);
    if (hasWords(first)) return first;
    const others = await ask('search', names).catch((error: unknown) => {
      if (isTimed(first)) return [];
      throw error;
    });
    const close = (Array.isArray(others) ? (others as Found[]) : []).filter(
      (one) => sec > 0 && Math.abs((one.duration ?? 0) - sec) <= CLOSE_SEC,
    );
    const all = [first, ...close.map(linesOf)].filter((lines) => lines.length > 0);
    const worded = all.find((lines) => hasWords(lines) && (!isTimed(first) || runAlong(first, lines)));
    return worded ?? all.find(isTimed) ?? all[0] ?? [];
  }

  return async (song) => {
    if (song.title === '' || song.artist === '' || song.artist === 'Unknown artist') return [];
    const key = JSON.stringify([song.title, song.artist, song.album, song.durationMs]);
    const before = known.get(key);
    if (before !== undefined) return before;
    try {
      const lines = await look(song);
      if (known.size >= KEEP) known.delete(known.keys().next().value!);
      known.set(key, lines);
      return lines;
    } catch {
      // Offline or busy: the song just has no lyrics now, and is asked for again later.
      return [];
    }
  };
}
