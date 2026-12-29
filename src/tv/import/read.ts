/** A song as another music service describes it. */
export interface Wanted {
  title: string;
  /** As written. May name several people. */
  artist: string;
  album: string;
  durationMs?: number;
}
export interface WantedList {
  name: string;
  songs: Wanted[];
}

/** Trimmed, and without halves of two-part letters, which cannot be sent. */
const text = (x: unknown): string =>
  typeof x === 'string'
    ? x.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, m => (m.length > 1 ? m : '?')).trim()
    : '';
const song = (title: unknown, artist: unknown, album: unknown = '', durationMs?: number): Wanted => ({
  title: text(title), artist: text(artist), album: text(album), durationMs,
});
/** One list, or none when it has no songs. */
const listOf = (name: string, songs: Wanted[]): WantedList[] => {
  const some = songs.filter(s => s.title);
  return some.length ? [{name: text(name) || 'Playlist', songs: some}] : [];
};

// ---------- Tables ----------
/** Rows of a CSV file: quotes may hold commas, line breaks and doubled quotes. */
export function csvRows(csv: string, separator = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c !== '"') {
        cell += c;
      } else if (csv[i + 1] === '"') {
        cell += c;
        i += 1;
      } else {
        quoted = false;
      }
    } else if (c === '"' && !cell) {
      quoted = true;
    } else if (c === separator || c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      cell = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else {
      cell += c;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter(r => r.some(x => x.trim()));
}

/** Tabs: iTunes writes quotes as they are, spreadsheets put them around a cell. */
const tabRows = (file: string): string[][] =>
  file
    .split('\n')
    .filter(line => line.trim())
    .map(line => line.split('\t').map(c => (/^"([^"]|"")*"$/.test(c) ? c.slice(1, -1).replace(/""/g, '"') : c)));

const TITLE = ['track name', 'track title', 'song name', 'song title', 'title', 'name', 'track', 'song'];
const ARTIST = ['artist name s', 'artist name', 'artist names', 'artist s', 'artists', 'artist', 'track artist'];
const ALBUM = ['album name', 'album title', 'album'];
const LIST = ['playlist name', 'playlist title', 'playlist'];
const LENGTH = /^(track |song |total )?(duration|length|time)( in)?( ms| milliseconds| s| sec| secs| seconds)?$/;

/** "3:45" or "1:02:03" in ms. */
function clock(value: string): number | undefined {
  const m = /^(?:(\d{1,2}):(?=\d\d:))?(\d{1,3}):([0-5]\d)$/.exec(value);
  if (!m || (m[1] && Number(m[2]) > 59)) {
    return undefined;
  }
  return (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 || undefined;
}
/** Each row's length. The column is judged as a whole, and left out when its unit is not clear. */
function lengths(names: string[], rows: string[][]): Array<number | undefined> {
  const units = names.map(n => LENGTH.exec(n)?.[4]?.trim() ?? (LENGTH.test(n) ? '?' : ''));
  const inMs = units.findIndex(u => u.startsWith('m'));
  const inSeconds = units.findIndex(u => u.startsWith('s'));
  // Next to a date, a time says when a song was played.
  const dated = names.some(n => n === 'date' || n === 'played at');
  const unclear = units.findIndex((u, i) => u === '?' && !(dated && names[i] === 'time'));
  const at = inMs >= 0 ? inMs : inSeconds >= 0 ? inSeconds : unclear;
  const cells = rows.map(r => text(r[at]));
  // Spreadsheets turn 3:45 into 3:45:00.
  const long = cells.filter(c => /^0*[1-9]\d*:\d\d:\d\d$/.test(c));
  const shifted = long.length > 0 && long.every(c => c.endsWith(':00'));
  const numbers = cells.map(c => (/^\d+([.,]\d+)?$/.test(c) ? Number(c.replace(',', '.')) : NaN));
  const sorted = numbers.filter(n => n > 0).sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const each =
    at === inMs ? 1
    : at === inSeconds ? 1000
    : middle >= 40_000 ? 1
    : middle >= 40 && middle <= 3600 ? 1000
    : 0;
  return cells.map((c, i) => {
    if (c.includes(':')) {
      return shifted ? undefined : clock(c);
    }
    const ms = Math.round(numbers[i] * each);
    return ms >= 1000 && ms <= 86_400_000 ? ms : undefined;
  });
}

function fromTable(file: string, fileName: string): WantedList[] {
  const told = /^sep=(.)\n/i.exec(file);
  const body = told ? file.slice(told[0].length) : file;
  const first = body.split('\n', 1)[0];
  for (const separator of told ? [told[1]] : [',', ';', '\t']) {
    const read = (part: string) => (separator === '\t' ? tabRows(part) : csvRows(part, separator));
    const names = (read(first)[0] ?? []).map(h => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
    // The clearest name wins: a file can have both "Title" and "Track", which is then a number.
    const column = (options: string[]) => names.indexOf(options.find(n => names.includes(n)) ?? '?');
    const [title, artist, album, list] = [TITLE, ARTIST, ALBUM, LIST].map(column);
    if (title < 0 || artist < 0) {
      continue;
    }
    const rows = read(body).slice(1);
    const long = lengths(names, rows);
    const lists = new Map<string, Wanted[]>();
    rows.forEach((r, i) => {
      const name = text(r[list]) || fileName;
      const songs = lists.get(name) ?? [];
      lists.set(name, songs);
      songs.push(song(r[title], r[artist], r[album], long[i]));
    });
    return [...lists].flatMap(([name, songs]) => listOf(name, songs));
  }
  return [];
}

// ---------- Spotify's own download ----------
interface SpotifyTrack {trackName?: string; artistName?: string; albumName?: string}
interface SpotifyItem {track?: SpotifyTrack | null; localTrack?: SpotifyTrack | null}
function fromJson(json: string): WantedList[] {
  const lists: unknown = JSON.parse(json)?.playlists;
  return (Array.isArray(lists) ? lists : []).flatMap((list: {name?: string; items?: SpotifyItem[]} | null) =>
    listOf(
      list?.name ?? '',
      (Array.isArray(list?.items) ? list.items : [])
        .map(item => item?.track ?? item?.localTrack)
        .map(t => song(t?.trackName, t?.artistName, t?.albumName)),
    ));
}

// ---------- Apple Music and iTunes ----------
const ENTITIES: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const decode = (s: string): string =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return name ? ENTITIES[name] ?? whole : code <= 0x10ffff ? String.fromCodePoint(code) : '?';
  });

type Plist = string | boolean | Plist[] | Map<string, Plist>;
/** The first value in an XML property list. Numbers and dates stay text. */
function plist(xml: string): Plist | undefined {
  const open: Array<{into: Plist[] | Map<string, Plist>; key: string}> = [];
  const tag = /<(\/?)(dict|array|key|string|integer|real|date|data|true|false)\b[^>]*?(\/?)>/g;
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    const [, closes, kind, empty] = m;
    let value: Plist = '';
    if (kind === 'dict' || kind === 'array') {
      if (!closes) {
        open.push({into: kind === 'dict' ? new Map() : [], key: ''});
      }
      if (!closes && !empty) {
        continue;
      }
      const done = open.pop();
      if (!done) {
        return undefined;
      }
      value = done.into;
    } else if (kind === 'true' || kind === 'false') {
      value = kind === 'true';
    } else if (!empty) {
      const end = xml.indexOf(`</${kind}>`, tag.lastIndex);
      if (closes || end < 0) {
        return undefined;
      }
      value = decode(xml.slice(tag.lastIndex, end));
      tag.lastIndex = end + kind.length + 3;
    }
    const parent = open[open.length - 1];
    if (!parent) {
      return value;
    }
    if (kind === 'key') {
      parent.key = String(value);
    } else if (Array.isArray(parent.into)) {
      parent.into.push(value);
    } else {
      parent.into.set(parent.key, value);
    }
  }
  return undefined;
}
function fromPlist(xml: string): WantedList[] {
  const get = (x: Plist | undefined, key: string) => (x instanceof Map ? x.get(key) : undefined);
  const all = (x: Plist | undefined) => (Array.isArray(x) ? x : []);
  const root = plist(xml);
  const tracks = get(root, 'Tracks');
  const read = (list: Plist) =>
    listOf(
      text(get(list, 'Name')),
      all(get(list, 'Playlist Items'))
        .map(item => get(tracks, String(get(item, 'Track ID'))))
        .filter(t => !['Podcast', 'Movie', 'TV Show'].some(kind => get(t, kind) === true))
        .map(t => song(get(t, 'Name'), get(t, 'Artist'), get(t, 'Album'), Number(get(t, 'Total Time')) || undefined)),
    );
  // "Distinguished" lists are Apple's own, such as Music, which is everything again.
  const own = (list: Plist) =>
    get(list, 'Master') !== true && get(list, 'Folder') !== true &&
    get(list, 'Distinguished Kind') === undefined && get(list, 'Name') !== 'Library';
  const lists = all(get(root, 'Playlists'));
  const made = lists.filter(own).flatMap(read);
  return made.length ? made : lists.flatMap(read);
}

// ---------- Lines ----------
/** "Artist - Title". Later dashes belong to the title. */
function split(line: string): Wanted | undefined {
  const m = /^(.*?\S)\s+[-–—]\s+(\S.*)$/.exec(line);
  return m ? song(m[2], m[1]) : undefined;
}
function fromM3u(file: string, fileName: string): WantedList[] {
  let name = '';
  const songs: Wanted[] = [];
  for (const line of file.split('\n')) {
    const info = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)?(?:[^,"]|"[^"]*")*,(.*)$/i.exec(line);
    const more = /^#(PLAYLIST|EXTALB|EXTART):(.*)$/i.exec(line);
    const last = songs[songs.length - 1];
    if (info) {
      const ms = Math.round(Number(info[1] ?? 0) * 1000);
      songs.push({...(split(info[2].trim()) ?? song(info[2], '')), durationMs: ms > 0 ? ms : undefined});
    } else if (more?.[1].toUpperCase() === 'PLAYLIST') {
      name = name || text(more[2]);
    } else if (more && last) {
      last[more[1].toUpperCase() === 'EXTALB' ? 'album' : 'artist'] ||= text(more[2]);
    }
  }
  return songs.some(s => s.artist) ? listOf(name || fileName, songs) : [];
}
/** One song a line. Only when most lines look like songs: any text file can end up here. */
function fromLines(file: string, fileName: string): WantedList[] {
  const lines = file.split('\n').map(l => l.trim()).filter(Boolean);
  const number = /^\d{1,5}[.)]\s+/;
  const numbered = lines.filter(l => number.test(l)).length > lines.length * 0.75;
  const songs = lines.map(l => split(numbered ? l.replace(number, '') : l));
  // A date or time in front means a chat or a log.
  const like = songs.filter(s =>
    s && s.artist.length + s.title.length < 300 && /\p{L}/u.test(s.artist) && /[\p{L}\p{N}]/u.test(s.title) &&
    !/^\W?\d{1,4}[/.:-]\d/.test(s.artist));
  return like.length > lines.length * 0.75 ? listOf(fileName, songs.filter((s): s is Wanted => !!s)) : [];
}

/**
 * Playlists in a file: Spotify's own download (Playlist1.json), a table (CSV, tabs) such as Exportify,
 * TuneMyMusic, Soundiiz and iTunes make, Apple Music's XML, M3U, or "Artist - Title" lines.
 * None when the file is something else.
 */
export function readLists(file: string, fileName: string): WantedList[] {
  const body = file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^\s*\n/, '');
  const base = fileName.replace(/^.*[\\/]/, '');
  const name = base.replace(/\.\w+$/, '').replace(/_/g, ' ').trim() || 'Playlist';
  try {
    if (/^\s*{/.test(body)) {
      return fromJson(body);
    }
    if (/^\s*</.test(body)) {
      return fromPlist(body);
    }
    if (/^#EXT(M3U|INF)/i.test(body) || /\.m3u8?$/i.test(base)) {
      return fromM3u(body, name);
    }
    const lists = fromTable(body, name);
    return lists.length || /\.(csv|tsv|json|xml|html?)$/i.test(base) ? lists : fromLines(body, name);
  } catch {
    return [];
  }
}

/** A file's text, whichever way it was saved. For the phone page: the TV has no TextDecoder. */
export function textOf(bytes: Uint8Array): string {
  const as = (kind: string, strict = false) => new TextDecoder(kind, {fatal: strict}).decode(bytes);
  const [a, b] = bytes;
  // Without a mark at the start, plain letters in UTF-16 still leave every other byte empty.
  const start = bytes.subarray(0, 200);
  const empty = [0, 1].map(side => start.filter((x, i) => i % 2 === side && x === 0).length / (start.length / 2));
  if ((a === 0xff && b === 0xfe) || (empty[1] > 0.7 && empty[0] < 0.1)) {
    return as('utf-16le');
  }
  if ((a === 0xfe && b === 0xff) || (empty[0] > 0.7 && empty[1] < 0.1)) {
    return as('utf-16be');
  }
  try {
    return as('utf-8', true);
  } catch {
    return as('windows-1252');
  }
}
