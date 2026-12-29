import {describe, expect, test} from 'vitest';
import {readLists, textOf, type Wanted} from '../src/tv/import/read';

const s = (title: string, artist: string, album = '', durationMs?: number): Wanted => ({title, artist, album, durationMs});
/** The one list's songs. */
const songs = (file: string, name = 'x.csv') => {
  const lists = readLists(file, name);
  expect(lists).toHaveLength(1);
  return lists[0].songs;
};
const lengthsOf = (head: string, ...cells: string[]) =>
  songs([`Title;Artist;${head}`, ...cells.map(c => `A;Ann;${c}`)].join('\n')).map(x => x.durationMs);

describe('tables', () => {
  test('Exportify, older and newer', () => {
    const old = `"Track URI","Track Name","Artist URI(s)","Artist Name(s)","Album URI","Album Name","Album Artist URI(s)","Album Artist Name(s)","Album Release Date","Album Image URL","Disc Number","Track Number","Track Duration (ms)","Track Preview URL","Explicit?","Popularity","ISRC","Added By","Added At"
"t:1","Rain, ""Again""","a:1, a:2","Ann, Bob","b:1","Wet Days","a:1","Ann","2001-01-01","http://x/y","1","3","201000","","false","50","XX1","me","2020-01-01T00:00:00Z"
"t:1","Rain, ""Again""","a:1, a:2","Ann, Bob","b:1","Wet Days","a:1","Ann","2001-01-01","http://x/y","1","3","201000","","false","50","XX1","me","2020-01-01T00:00:00Z"`;
    const rain = s('Rain, "Again"', 'Ann, Bob', 'Wet Days', 201000);
    expect(readLists(old, 'wet_days.csv')).toEqual([{name: 'wet days', songs: [rain, rain]}]);
    expect(songs('Track URI,Track Name,Album Name,Artist Name(s),Release Date,Duration (ms),Popularity\nt:1,Sun,Days,Ann;Bob,2001,99000,3'))
      .toEqual([s('Sun', 'Ann;Bob', 'Days', 99000)]);
  });
  test('one list for each playlist name, in order', () => {
    const file = 'Track name,Artist name,Album,Playlist name,Type,ISRC\nA,Ann,X,Gym,Playlist,1\nB,Bob,Y,"Home, late",Playlist,2\nC,Cat,Z,Gym,Playlist,3\nD,Dan,Z,,Playlist,4\nA,Ann,X,Gym,Playlist,1';
    expect(readLists(file, 'My TuneMyMusic.csv')).toEqual([
      {name: 'Gym', songs: [s('A', 'Ann', 'X'), s('C', 'Cat', 'Z'), s('A', 'Ann', 'X')]},
      {name: 'Home, late', songs: [s('B', 'Bob', 'Y')]},
      {name: 'My TuneMyMusic', songs: [s('D', 'Dan', 'Z')]},
    ]);
  });
  test('semicolons, a separator line, tabs and old Mac line ends', () => {
    const one = [s('Hi, you', 'Ann', 'X')];
    expect(songs('title;artist;album\nHi, you;Ann;X')).toEqual(one);
    expect(songs('sep=;\r\ntitle;artist;album\r\n"Hi, you";Ann;X\r\n')).toEqual(one);
    expect(songs('Title\tArtist\tAlbum\r"Hi, you"\tAnn\tX\r', 'x.tsv')).toEqual(one);
    expect(songs('\tTitle\tArtist\n1\tHi\tAnn', 'x.tsv')).toEqual([s('Hi', 'Ann')]);
  });
  test('iTunes text: seconds, and quotes that belong to the title', () => {
    const file = 'Name\tArtist\tComposer\tAlbum\tGenre\tSize\tTime\tTrack Number\tDate Added\r"Sun\tAnn\t\tDays\tPop\t5000000\t215\t2\t1/2/20, 10:00\rB "Two"\tBob\t\tDays\tPop\t5000000\t64\t3\t1/2/20, 10:00\r';
    expect(readLists(file, 'Road.txt')).toEqual([{name: 'Road', songs: [s('"Sun', 'Ann', 'Days', 215000), s('B "Two"', 'Bob', 'Days', 64000)]}]);
  });
  test('Title before Track, and other alphabets', () => {
    expect(songs('Track,Title,Artist\n7,夜の歌,花\n8,Песня,Аня\n9,אור,נועה')).toEqual([s('夜の歌', '花'), s('Песня', 'Аня'), s('אור', 'נועה')]);
  });
  test('half letters become something that can be sent', () => {
    expect(songs(JSON.stringify({playlists: [{name: 'x', items: [{track: {trackName: 'A\ud83d', artistName: 'Ann 😀', albumName: ''}}]}]})))
      .toEqual([s('A?', 'Ann 😀')]);
  });
});

describe('lengths, never guessed', () => {
  test.each([
    ['Duration (ms)', ['201000', '', 'x', '215'], [201000, undefined, undefined, undefined]],
    ['duration_ms', ['201000'], [201000]],
    ['Duration (seconds)', ['20', '215.4'], [20000, 215400]],
    ['Duration', ['3:45', '1:02:03', '00:03:45', '3:75', '-', '0:00'], [225000, 3723000, 225000, undefined, undefined, undefined]],
    ['Length', ['215', '8', '7300'], [215000, 8000, 7300000]],
    ['Duration', ['201000', '185000'], [201000, 185000]],
    // Minutes? Seconds? Hundredths?
    ['Duration', ['3', '4'], [undefined, undefined]],
    ['Duration', ['3.45', '4,10'], [undefined, undefined]],
    ['Duration', ['9000'], [undefined]],
    // 3:45 after a spreadsheet has been at it.
    ['Time', ['3:45:00', '4:10:00'], [undefined, undefined]],
    ['Size', ['215'], [undefined]],
  ])('%s %j', (head, cells, want) => expect(lengthsOf(head, ...cells)).toEqual(want));
  test('the time a song was played is not its length', () => {
    expect(songs('Date,Time,Title,Artist\n2020-01-01,14:32,A,Ann')).toEqual([s('A', 'Ann')]);
  });
});

describe('Apple Music XML', () => {
  const track = (id: number, name: string, more = '') =>
    `<key>${id}</key><dict><key>Track ID</key><integer>${id}</integer><key>Name</key><string>${name}</string><key>Artist</key><string>Ann &#38; Bob</string><key>Total Time</key><integer>${id}000</integer>${more}</dict>`;
  const list = (name: string, ids: number[], more = '') =>
    `<dict><key>Name</key><string>${name}</string>${more}<key>Playlist ID</key><integer>9</integer><key>All Items</key><true/><key>Playlist Items</key><array>${ids.map(id => `<dict><key>Track ID</key><integer>${id}</integer></dict>`).join('\n')}</array></dict>`;
  const file = (...lists: string[]) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict><key>Major Version</key><integer>1</integer><key>Tracks</key><dict>${
      track(200, 'Sun &lt;3 &amp;amp;')}${track(100, 'M&#xe9;', '<key>Album</key><string>&quot;X&quot;</string>')}${track(300, 'Talk', '<key>Podcast</key><true/>')
    }</dict><key>Playlists</key><array>${lists.join('')}</array></dict></plist>`;
  const sun = s('Sun <3 &amp;', 'Ann & Bob', '', 200000);
  const me = s('Mé', 'Ann & Bob', '"X"', 100000);
  const master = list('Library', [200, 100], '<key>Master</key><true/><key>Visible</key><false/>');

  test("the playlist's own order, repeats kept, podcasts and lost songs left out", () => {
    expect(readLists(file(list('Trip &amp; back', [100, 200, 300, 999, 100])), 'x.xml')).toEqual([{name: 'Trip & back', songs: [me, sun, me]}]);
  });
  test('without the library and folders, unless there is nothing else', () => {
    const folder = list('All', [200, 100], '<key>Folder</key><true/>');
    const music = list('Music', [200, 100], '<key>Distinguished Kind</key><integer>4</integer>');
    expect(readLists(file(master, music, folder, list('Trip', [100])), 'x.xml').map(l => l.name)).toEqual(['Trip']);
    expect(readLists(file(master), 'x.xml')).toEqual([{name: 'Library', songs: [sun, me]}]);
  });
  test('cut short, empty or another XML', () => {
    const whole = file(list('Trip', [100]));
    for (let at = 0; at < whole.length - 20; at += 7) {
      expect(readLists(whole.slice(0, at), 'x.xml')).toEqual([]);
    }
    expect(readLists('<plist><dict/></plist>', 'x.xml')).toEqual([]);
    expect(readLists('<html><body>Ann - Sun</body></html>', 'x')).toEqual([]);
  });
});

describe('M3U', () => {
  test('names, lengths, albums', () => {
    const file = '#EXTM3U\r\n#PLAYLIST:Late Night\r\n#EXTINF:215,Ann - Sun - Live\r\nC:\\a.mp3\r\n#EXTINF:-1,花 – 夜\r\n#EXTALB:X\r\nb.mp3\r\n#EXTINF:12.5 tag="a,b",Bob - Moon\r\nc.mp3\r\n#EXTINF:9,Alone\r\n#EXTART:Cat\r\nd.mp3';
    expect(readLists(file, 'x.m3u8')).toEqual([{name: 'Late Night', songs: [
      s('Sun - Live', 'Ann', '', 215000), s('夜', '花', 'X'), s('Moon', 'Bob', '', 12500), s('Alone', 'Cat', '', 9000),
    ]}]);
  });
  test('the file name when it has none, and nothing from bare paths', () => {
    expect(readLists('#EXTINF:1,Ann - Sun\na.mp3', 'my_list.m3u')[0].name).toBe('my list');
    expect(readLists('#EXTM3U\na - b.mp3\nc - d.mp3', 'x.m3u')).toEqual([]);
  });
});

describe('one song a line', () => {
  test('dashes, numbers, blank lines, a heading', () => {
    const file = '1. Ann - Sun\n\n2. Bob – Moon\n3. The Dash-Ers — Hy-phen - Live\n4. Ann - Sun\n5) 311 - Up\n';
    expect(readLists(file, 'Mix.txt')).toEqual([{name: 'Mix', songs: [
      s('Sun', 'Ann'), s('Moon', 'Bob'), s('Hy-phen - Live', 'The Dash-Ers'), s('Sun', 'Ann'), s('Up', '311'),
    ]}]);
    expect(songs('My mix\nAnn - A\nAnn - B\nAnn - C\nAnn - D\nAnn - E', 'x.txt')).toHaveLength(5);
    expect(songs('99. Ann - A\nBob - B', 'x.txt')[0].artist).toBe('99. Ann');
  });
  test.each([
    'Dear Ann,\nthe weather - as always - is bad.\nSee you soon\nBob',
    '12/27/26, 10:15 PM - Ann: hello\n12/27/26, 10:16 PM - Bob: hi',
    '[2026-01-02 10:00] - started\n[2026-01-02 10:01] - stopped',
    'well-known\nco-operate',
    '- milk\n- eggs',
    '\n\n \n',
  ])('nothing in %j', file => expect(readLists(file, 'notes.txt')).toEqual([]));
});

test.each(['', '\0\0\0', '{"playlists":[{"name":1,"items":{}}]}', '{"playlists":[null]}', '"', 'Title,Artist', 'Title,Artist\n,Ann', '#EXTM3U', '#EXTINF', '<', '<plist>', '\uFFFD\u0001PNG\n', 'sep=;'])(
  'nothing, and no error, in %j', file => ['x.csv', 'x.txt', 'x.m3u', 'x'].forEach(n => expect(readLists(file, n)).toEqual([])));

describe('text of a file', () => {
  const said = 'Title\tArtist\nÉté 夜\tAnn';
  const le = Buffer.from(said, 'utf16le');
  const be = Buffer.from(le).swap16();
  test.each([
    ['UTF-8', Buffer.from(said)],
    ['UTF-8, marked', Buffer.from(`\uFEFF${said}`)],
    ['UTF-16 LE, marked', Buffer.from(`\uFEFF${said}`, 'utf16le')],
    ['UTF-16 BE, marked', Buffer.from(`\uFEFF${said}`, 'utf16le').swap16()],
    ['UTF-16 LE', le],
    ['UTF-16 BE', be],
  ])('%s', (_, bytes) => expect(textOf(new Uint8Array(bytes))).toBe(said));
  test('older Windows files, and nothing at all', () => {
    expect(textOf(new Uint8Array([0x45, 0x74, 0xe9, 0x20, 0x96, 0x20, 0x80]))).toBe('Eté – €');
    expect(textOf(new Uint8Array())).toBe('');
    expect(readLists(textOf(new Uint8Array(400).map((_, i) => (i * 73) % 256)), 'x.txt')).toEqual([]);
  });
});
