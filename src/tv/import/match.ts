import type {MusicServer, Song} from '../core/types';
import type {Wanted} from './read';

/**
 * sure: the same recording. check: probably, but a person should look.
 * missing: not in the library. unknown: the server did not answer.
 */
export type Verdict = 'sure' | 'check' | 'missing' | 'unknown';
export interface Match {
  wanted: Wanted;
  verdict: Verdict;
  song?: Song;
  /** For check: what differs, in words for the person. */
  why?: string;
}

/** Same letters, whatever the accents, case and punctuation. Keeps every alphabet. */
export const plain = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘`´]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Other recordings of a song. "Live" counts only as a label, never inside a title such as Live Forever. */
const KINDS: Array<[string, RegExp]> = [
  ['live', /\b(live|unplugged|in concert)\b/],
  ['remix', /\b(remix|rmx|mix|rework|bootleg|dub|mashup)\b/],
  ['acoustic', /\b(acoustic|stripped)\b/],
  ['demo', /\b(demo|rehearsal|outtake|alternate|alternative|early)\b/],
  ['instrumental', /\b(instrumental|karaoke|backing track)\b/],
  ['cover', /\b(cover|tribute|made famous|originally performed|in the style of)\b/],
  ['edit', /\b(edit|extended|short version|single version|radio)\b/],
  ['re-recorded', /\b(re ?recorded|taylors version|sped up|slowed)\b/],
];
const LABEL = /\b(remaster(ed)?|version|mono|stereo|deluxe|bonus|explicit|clean|album|original|anniversary|edition|from|soundtrack|\d{4})\b/;
const GUESTS = /\s*[([]?\b(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]?/i;

const kindsIn = (label: string): string[] => KINDS.filter(([, words]) => words.test(label)).map(([kind]) => kind);

interface Parts {
  /** The title without labels, for comparing. */
  base: string;
  /** The same, still as written, for searching. */
  shown: string;
  kinds: string[];
  guests: string;
}
export function titleParts(title: string): Parts {
  let shown = title;
  let guests = '';
  const kinds = new Set<string>();
  // "with" is a guest only in brackets: Dancing with Myself is a title.
  const guest = GUESTS.exec(title);
  if (guest && guest.index > 0 && (!/^\s*with/i.test(guest[0]) || /^\s*[([]/.test(guest[0]))) {
    guests = guest[1];
    shown = shown.replace(guest[0], ' ');
  }
  shown = shown.replace(/\s*[([]([^)\]]*)[)\]]/g, (whole, inside: string, at: number) => {
    const label = plain(inside);
    const found = kindsIn(label);
    found.forEach(k => kinds.add(k));
    return at > 0 && (found.length || LABEL.test(label)) ? '' : whole;
  });
  const dash = /\s+[-–—]\s+(.+)$/.exec(shown);
  if (dash && dash.index > 0) {
    const label = plain(dash[1]);
    const found = kindsIn(label);
    if (found.length || LABEL.test(label)) {
      found.forEach(k => kinds.add(k));
      shown = shown.slice(0, dash.index);
    }
  }
  shown = shown.trim() || title;
  return {base: plain(shown), shown, kinds: [...kinds].sort(), guests};
}

const NOBODY = new Set(['', 'various artists', 'various', 'unknown artist', 'unknown']);
/** Everyone named, and the whole as one name: some names have commas in them. */
function people(names: string): Set<string> {
  const all = [names, ...names.split(/\s*[,;/&+]\s*|\s+(?:feat\.?|ft\.?|featuring|with|and|x|vs\.?)\s+/i)];
  return new Set(all.map(n => plain(n).replace(/^the /, '')).filter(n => !NOBODY.has(n)));
}

/** 1 for the same text, 0 for nothing in common. */
function likeness(a: string, b: string): number {
  if (a === b) {
    return 1;
  }
  const size = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > size * 0.2) {
    return 0;
  }
  let row = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return 1 - row[b.length] / size;
}

const CLOSE_MS = 3000;
const NEAR_MS = 10_000;
const ALIKE = 0.85;
const albumName = (name: string) => titleParts(name).base;

/** Without what is in brackets: albums add names there that playlists leave out. */
const bare = (shown: string) => shown.replace(/(\S)\s*[([][^)\]]*[)\]]/g, '$1').trim();
/** The same title, but only one of the two has something in brackets. */
function onlyBracketsApart(a: string, b: string): boolean {
  const [x, y] = [bare(a), bare(b)];
  return plain(x) !== '' && plain(x) === plain(y) && (x === a.trim()) !== (y === b.trim());
}
const BRACKETS = 0.9;

interface Judged {
  song: Song;
  verdict: 'sure' | 'check';
  why?: string;
  score: number;
}
function judge(wanted: Wanted, song: Song): Judged | null {
  const a = titleParts(wanted.title);
  const b = titleParts(song.title);
  const brackets = a.base !== b.base && onlyBracketsApart(a.shown, b.shown);
  const alike = brackets ? BRACKETS : likeness(a.base, b.base);
  if (!a.base || alike < ALIKE) {
    return null;
  }
  const want = people(`${wanted.artist}`);
  const have = people(`${song.artist}`);
  people(b.guests).forEach(n => have.add(n));
  if (![...want].some(n => have.has(n))) {
    return null;
  }
  const sameAlbum = !!wanted.album && albumName(wanted.album) === albumName(song.album);
  // A live album often labels only itself, not its songs.
  const kindsOf = (parts: Parts, album: string) =>
    new Set([...parts.kinds, ...(sameAlbum ? [] : kindsIn(plain(album)).filter(k => k === 'live'))]);
  const ka = kindsOf(a, wanted.album);
  const kb = kindsOf(b, song.album);
  const extra = [...kb].filter(k => !ka.has(k));
  const lost = [...ka].filter(k => !kb.has(k));
  if ([...extra, ...lost].some(k => k === 'instrumental' || k === 'cover')) {
    return null;
  }
  const apart = wanted.durationMs && song.durationMs ? Math.abs(wanted.durationMs - song.durationMs) : undefined;
  const why =
    extra.length ? `Yours is a different version (${extra.join(', ')})`
    : lost.length ? `The playlist has a different version (${lost.join(', ')})`
    : brackets ? 'One title has more in brackets'
    : alike < 1 ? 'The title is spelled differently'
    : apart === undefined && !wanted.album ? (plain(wanted.title) === plain(song.title) ? undefined : 'The title is a little different')
    : apart === undefined ? (sameAlbum ? undefined : 'Yours is from another album')
    : apart <= CLOSE_MS ? undefined
    : `Yours is ${Math.round(apart / 1000)} seconds ${song.durationMs > wanted.durationMs! ? 'longer' : 'shorter'}`;
  const score =
    alike * 4 - (extra.length + lost.length) * 3 + (sameAlbum ? 1 : 0) -
    (apart === undefined ? 0 : apart <= CLOSE_MS ? 0 : apart <= NEAR_MS ? 1 : 2);
  return {song, verdict: why ? 'check' : 'sure', why, score};
}

export function pick(wanted: Wanted, songs: Song[]): Match {
  const [best] = songs
    .map(song => judge(wanted, song))
    .filter((j): j is Judged => j !== null)
    .sort((x, y) => (x.verdict === y.verdict ? y.score - x.score : x.verdict === 'sure' ? -1 : 1));
  return best ? {wanted, verdict: best.verdict, song: best.song, why: best.why} : {wanted, verdict: 'missing'};
}

const AT_ONCE = 4;
/** In the order given. A song the server could not be asked about is never called missing. */
export async function matchAll(
  server: Pick<MusicServer, 'findSongs'>,
  list: Wanted[],
  onDone: (done: number) => void = () => undefined,
  stopped: () => boolean = () => false,
): Promise<Match[]> {
  const out: Match[] = new Array(list.length);
  let next = 0;
  let done = 0;
  const work = async () => {
    while (next < list.length && !stopped()) {
      const at = next++;
      const wanted = list[at];
      const [first = wanted.artist] = wanted.artist.split(/\s*[,;]\s*/);
      out[at] = await server.findSongs(titleParts(wanted.title).shown, first).then(
        songs => pick(wanted, songs),
        (): Match => ({wanted, verdict: 'unknown'}),
      );
      onDone(++done);
    }
  };
  await Promise.all(Array.from({length: AT_ONCE}, work));
  return out;
}
