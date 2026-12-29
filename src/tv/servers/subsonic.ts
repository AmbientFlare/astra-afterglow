import {songsByAlbum} from './songsByAlbum';
import {ServerError} from '../core/types';
import type {
  Album,
  AlbumSort,
  Artist,
  Credentials,
  FoundServer,
  Genre,
  LyricLine,
  MusicServer,
  Page,
  Playlist,
  ServerProfile,
  Song,
  StreamSource,
} from '../core/types';
import {query, request, sleep, statusError, strangeReply} from './http';
import type {Params, Raw} from './http';
import {md5} from './md5';
import {route} from './route';
import {
  CLIENT,
  MAX_PAGE,
  audioFormat,
  bool,
  chunks,
  collectSimilar,
  playlistChanged,
  getDeviceId,
  list,
  num,
  plainText,
  profileId,
  randomText,
  shuffled,
  str,
} from './shared';

/** Not 1.16.1: Airsonic refuses clients newer than its own 1.15.0. */
export const API = {v: '1.13.0', c: CLIENT, f: 'json'};

export interface Envelope {
  body: Raw;
  /** Errors can come back as XML even when JSON was asked for. */
  xml: boolean;
}

const attributes = (text: string): Raw => {
  const out: Raw = {};
  const pattern = /([\w:]+)\s*=\s*"([^"]*)"/g;
  let match = pattern.exec(text);
  while (match) {
    out[match[1]] = match[2];
    match = pattern.exec(text);
  }
  return out;
};

export const parseEnvelope = (text: string): Envelope | null => {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (trimmed[0] === '{') {
    try {
      const body = JSON.parse(trimmed)['subsonic-response'];
      return body && typeof body === 'object' && (body.status || body.version)
        ? {body, xml: false}
        : null;
    } catch {
      return null;
    }
  }
  const root =
    /^(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<subsonic-response\b([^>]*)>/.exec(
      trimmed,
    );
  if (!root) {
    return null;
  }
  const body = attributes(root[1]);
  const error = /<error\b([^>]*)>/.exec(trimmed);
  if (error) {
    body.error = attributes(error[1]);
  }
  return {body, xml: true};
};

const NAMES: Record<string, string> = {
  navidrome: 'Navidrome',
  gonic: 'gonic',
  lms: 'LMS',
  ampache: 'Ampache',
  airsonic: 'Airsonic',
  'airsonic-advanced': 'Airsonic',
  subsonic: 'Subsonic',
};
export const productName = (body: Raw): string => {
  const type = str(body.type);
  if (type) {
    return NAMES[type.toLowerCase()] ?? type[0].toUpperCase() + type.slice(1);
  }
  return /^1\.15\./.test(String(body.version)) ? 'Airsonic' : 'Subsonic';
};

const envelopeError = (body: Raw): ServerError => {
  switch (num(body.error?.code)) {
    case 40:
    case 41:
    case 42:
    case 43:
    case 44:
      return new ServerError(
        'auth',
        'Your server no longer accepts this sign-in. Sign in again.',
      );
    case 50:
      return new ServerError(
        'unsupported',
        'Your account is not allowed to do that on this server.',
      );
    case 20:
    case 30:
    case 60:
      return new ServerError(
        'unsupported',
        'Your music server does not offer that.',
      );
    case 70:
      return new ServerError(
        'notFound',
        'That is not on your music server any more.',
      );
    default:
      return statusError(500);
  }
};

const toArtist = (raw: Raw): Artist => ({
  id: String(raw.id),
  name: str(raw.name) ?? 'Unknown artist',
  albumCount: num(raw.albumCount),
  artId: str(raw.coverArt),
  favorite: !!raw.starred,
});

const seconds = (value: unknown): number | undefined => {
  const n = num(value);
  return n === undefined ? undefined : Math.round(n * 1000);
};

const toAlbum = (raw: Raw): Album => ({
  id: String(raw.id),
  name: str(raw.name) ?? str(raw.title) ?? str(raw.album) ?? 'Unknown album',
  artist: str(raw.displayArtist) ?? str(raw.artist) ?? 'Unknown artist',
  artistId: str(raw.artistId),
  year: num(raw.year) || undefined,
  songCount: num(raw.songCount),
  durationMs: seconds(raw.duration),
  genre: str(raw.genre),
  artId: str(raw.coverArt),
  favorite: !!raw.starred,
});

const toSong = (raw: Raw): Song => {
  const {container, codec: guess} = audioFormat(raw.suffix ?? 'mp3');
  const type = String(raw.contentType ?? '').toLowerCase();
  let codec = guess;
  if (container === 'ogg') {
    codec = /opus/.test(type) ? 'opus' : /flac/.test(type) ? 'flac' : 'vorbis';
  } else if (
    container === 'm4a' &&
    // Subsonic never names the codec. Only lossless files have a bit depth,
    // and AAC does not reach these rates.
    ((num(raw.bitDepth) ?? 0) > 0 || (num(raw.bitRate) ?? 0) > 520)
  ) {
    codec = 'alac';
  }
  const gain = raw.replayGain as Raw | undefined;
  const levels = gain && {
    trackDb: num(gain.trackGain),
    albumDb: num(gain.albumGain),
    trackPeak: num(gain.trackPeak) || undefined,
    albumPeak: num(gain.albumPeak) || undefined,
  };
  return {
    id: String(raw.id),
    title: str(raw.title) ?? 'Unknown song',
    artist: str(raw.displayArtist) ?? str(raw.artist) ?? 'Unknown artist',
    artistId: str(raw.artistId),
    album: str(raw.album) ?? '',
    albumId: str(raw.albumId),
    track: num(raw.track),
    disc: num(raw.discNumber),
    durationMs: seconds(raw.duration) ?? 0,
    codec,
    container,
    bitRate: num(raw.bitRate),
    channels: num(raw.channelCount),
    genre: str(raw.genre),
    artId: str(raw.coverArt),
    favorite: !!raw.starred,
    gain:
      levels && (levels.trackDb !== undefined || levels.albumDb !== undefined)
        ? levels
        : undefined,
  };
};

const toSongs = (raw: unknown): Song[] =>
  list(raw)
    .filter(
      (one) => one.id !== undefined && !bool(one.isDir) && !bool(one.isVideo),
    )
    .map(toSong);

const plainLyrics = (text: unknown): LyricLine[] =>
  String(text ?? '').trim()
    ? String(text)
        .trim()
        .split(/\r?\n/)
        .map((line) => ({text: line.replace(/^(\[[\d:.]+\])+\s*/, '').trim()}))
    : [];

const SORTS: Record<AlbumSort, string> = {
  name: 'alphabeticalByName',
  artist: 'alphabeticalByArtist',
  newest: 'newest',
  recent: 'recent',
  frequent: 'frequent',
  random: 'random',
};

const ARTISTS_KEPT_MS = 10 * 60 * 1000;
const FAVORITES_KEPT_MS = 60 * 1000;
const BIO_WAIT_MS = 2500;
/** Keeps addresses short enough for every server and proxy. */
const IDS_PER_CALL = 100;
const FIND = 60;

interface Starred {
  songs: Song[];
}

export class SubsonicServer implements MusicServer {
  private artistList?: {at: number; value: Promise<Artist[]>};
  private starred?: {at: number; value: Promise<Starred>};
  /** Songs already counted as played since they last started. */
  private counted = new Set<string>();
  private startedAt = new Map<string, number>();
  private everySong = '""';
  private listsByAlbum = false;
  private readonly byAlbum = songsByAlbum(
    (offset, limit) => this.albums({sort: 'name', offset, limit}),
    async (id) => (await this.album(id)).songs,
  );

  constructor(
    readonly profile: ServerProfile,
    /** Still signing in, so not the server in use. */
    private other = false,
  ) {}

  private auth(): Params {
    const {secret, userName} = this.profile;
    if (secret.type === 'apiKey') {
      // The rules forbid sending a user name next to a key.
      return {apiKey: secret.key};
    }
    return secret.type === 'saltToken'
      ? {u: userName, t: secret.token, s: secret.salt}
      : {};
  }

  private has(extension: string): boolean {
    return this.profile.extensions.includes(extension);
  }

  private url(method: string, params: Params): string {
    return `${this.profile.baseUrl}/rest/${method}.view?${query({
      ...params,
      ...this.auth(),
      ...API,
    })}`;
  }

  /** Full reply, errors included. */
  async envelope(
    method: string,
    params: Params,
    read: boolean,
    timeoutMs?: number,
  ): Promise<Raw> {
    const reply = await (this.has('formPost')
      ? // Keeps the sign-in out of the server's access log.
        request(`${this.profile.baseUrl}/rest/${method}.view`, {
          read,
          other: this.other,
          timeoutMs,
          method: 'POST',
          headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: query({...params, ...this.auth(), ...API}),
        })
      : request(this.url(method, params), {
          read,
          other: this.other,
          timeoutMs,
        }));
    const envelope = parseEnvelope(reply.text);
    if (!envelope) {
      if (reply.status >= 400) {
        // A missing method is a plain 404 here; a missing song is error 70.
        throw statusError(reply.status === 404 ? 501 : reply.status);
      }
      throw strangeReply();
    }
    if (envelope.xml && !envelope.body.error && read) {
      throw strangeReply();
    }
    return envelope.body;
  }

  private async get(
    method: string,
    params: Params = {},
    timeoutMs?: number,
  ): Promise<Raw> {
    const body = await this.envelope(method, params, true, timeoutMs);
    if (body.error || body.status === 'failed') {
      throw envelopeError(body);
    }
    return body;
  }

  private async change(method: string, params: Params): Promise<Raw> {
    const body = await this.envelope(method, params, false);
    if (body.error || body.status === 'failed') {
      throw envelopeError(body);
    }
    return body;
  }

  private allArtists(): Promise<Artist[]> {
    if (!this.artistList || Date.now() - this.artistList.at > ARTISTS_KEPT_MS) {
      const value = this.get('getArtists').then((body) =>
        list(body.artists?.index).reduce<Artist[]>((all, index) => {
          list(index.artist).forEach((raw) => all.push(toArtist(raw)));
          return all;
        }, []),
      );
      const entry = {at: Date.now(), value};
      this.artistList = entry;
      value.catch(() => {
        if (this.artistList === entry) {
          this.artistList = undefined;
        }
      });
    }
    return this.artistList.value;
  }

  private favorites(): Promise<Starred> {
    if (!this.starred || Date.now() - this.starred.at > FAVORITES_KEPT_MS) {
      const value = this.get('getStarred2').then((body) => ({
        songs: toSongs(body.starred2?.song),
      }));
      const entry = {at: Date.now(), value};
      this.starred = entry;
      value.catch(() => {
        if (this.starred === entry) {
          this.starred = undefined;
        }
      });
    }
    return this.starred.value;
  }

  async artists(offset: number, limit: number): Promise<Page<Artist>> {
    const all = await this.allArtists();
    return {
      items: all.slice(offset, offset + limit),
      total: all.length,
      hasMore: offset + limit < all.length,
    };
  }

  async artist(id: string) {
    // Biographies are fetched by the server from the internet; do not let a
    // slow one hold the page.
    const bio = Promise.race([
      this.get('getArtistInfo2', {id, count: 0}, BIO_WAIT_MS * 2)
        .then((body) => plainText(body.artistInfo2?.biography))
        .catch(() => undefined),
      sleep(BIO_WAIT_MS).then(() => undefined),
    ]);
    const body = await this.get('getArtist', {id});
    if (!body.artist) {
      throw statusError(404);
    }
    const albums = list(body.artist.album).map(toAlbum);
    return {
      artist: {
        ...toArtist(body.artist),
        albumCount: num(body.artist.albumCount) ?? albums.length,
      },
      albums: albums.sort((a, b) => (b.year ?? 0) - (a.year ?? 0)),
      bio: await bio,
    };
  }

  async topSongs(artist: Artist, limit: number): Promise<Song[]> {
    try {
      const body = await this.get('getTopSongs', {
        artist: artist.name,
        count: limit,
      });
      const songs = toSongs(body.topSongs?.song);
      if (songs.length) {
        return songs.slice(0, limit);
      }
    } catch (error) {
      if (!(error instanceof ServerError) || error.reason === 'unreachable') {
        throw error;
      }
    }
    // The server only knows this with Last.fm set up; show the newest albums.
    const albums = (await this.artist(artist.id)).albums.slice(0, 2);
    const songs: Song[] = [];
    for (const album of albums) {
      if (songs.length < limit) {
        songs.push(...(await this.album(album.id)).songs);
      }
    }
    return songs.slice(0, limit);
  }

  async albums(q: {
    sort: AlbumSort;
    genre?: Genre;
    favorite?: boolean;
    offset: number;
    limit: number;
  }): Promise<Page<Album>> {
    const size = Math.min(q.limit, MAX_PAGE);
    const type = q.favorite ? 'starred' : q.genre ? 'byGenre' : SORTS[q.sort];
    const body = await this.get('getAlbumList2', {
      type,
      size,
      offset: q.offset,
      genre: type === 'byGenre' ? q.genre?.name : undefined,
    });
    const items = list(body.albumList2?.album).map(toAlbum);
    return {
      items:
        q.favorite && q.genre
          ? items.filter((album) => album.genre === q.genre?.name)
          : items,
      // Asking for more random albums would only repeat some of these.
      hasMore: type !== 'random' && items.length >= size,
    };
  }

  async album(id: string) {
    const body = await this.get('getAlbum', {id});
    if (!body.album) {
      throw statusError(404);
    }
    return {album: toAlbum(body.album), songs: toSongs(body.album.song)};
  }

  async songs(q: {
    genre?: Genre;
    favorite?: boolean;
    random?: boolean;
    offset: number;
    limit: number;
  }): Promise<Page<Song>> {
    const size = Math.min(q.limit, MAX_PAGE);
    const genre = q.genre?.name;
    if (q.favorite) {
      let {songs} = await this.favorites();
      if (genre) {
        songs = songs.filter((song) => song.genre === genre);
      }
      if (q.random) {
        return {
          items: shuffled(songs).slice(0, size),
          total: songs.length,
          hasMore: false,
        };
      }
      return {
        items: songs.slice(q.offset, q.offset + size),
        total: songs.length,
        hasMore: q.offset + size < songs.length,
      };
    }
    if (q.random) {
      const body = await this.get('getRandomSongs', {size, genre});
      return {items: toSongs(body.randomSongs?.song), hasMore: false};
    }
    if (genre) {
      const body = await this.get('getSongsByGenre', {
        genre,
        count: size,
        offset: q.offset,
      });
      const raw = list(body.songsByGenre?.song);
      return {items: toSongs(raw), hasMore: raw.length >= size};
    }
    const page = async (text: string) =>
      list(
        (
          await this.get('search3', {
            query: text,
            artistCount: 0,
            albumCount: 0,
            songCount: size,
            songOffset: q.offset,
          })
        ).searchResult3?.song,
      );
    let raw = await page(this.everySong);
    if (!raw.length && q.offset === 0 && this.everySong) {
      // Two quote marks mean "everything" on most servers; the written rule
      // is an empty search.
      raw = await page('');
      if (raw.length) {
        this.everySong = '';
      }
    }
    if (!raw.length && (q.offset === 0 || this.listsByAlbum)) {
      // Airsonic finds songs by words, but has no way to ask for all of them.
      this.listsByAlbum = true;
      return this.byAlbum(q.offset, size);
    }
    return {items: toSongs(raw), hasMore: raw.length >= size};
  }

  async genres(): Promise<Genre[]> {
    const body = await this.get('getGenres');
    return list(body.genres?.genre)
      .map((raw) => str(raw.value) ?? str(raw.name))
      .filter((name): name is string => !!name)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({id: name, name}));
  }

  private toPlaylist(raw: Raw): Playlist {
    const owner = str(raw.owner);
    const {secret, userName} = this.profile;
    const mine =
      !owner ||
      // With a key the user name may be unknown; let the server decide.
      (secret.type === 'apiKey' && !userName) ||
      owner.toLowerCase() === userName.toLowerCase();
    // Ampache 8 says read-only the wrong way round. Its smart lists start with "sp-".
    const fixed = /ampache/i.test(this.profile.product) ? /^sp-/.test(String(raw.id)) : bool(raw.readonly);
    return {
      id: String(raw.id),
      name: str(raw.name) ?? 'Playlist',
      songCount: num(raw.songCount),
      durationMs: seconds(raw.duration),
      artId: str(raw.coverArt),
      editable: !fixed && mine,
    };
  }

  async playlists(): Promise<Playlist[]> {
    const body = await this.get('getPlaylists');
    return list(body.playlists?.playlist).map((raw) => this.toPlaylist(raw));
  }

  async playlist(id: string) {
    const body = await this.get('getPlaylist', {id});
    if (!body.playlist) {
      throw statusError(404);
    }
    return {
      playlist: this.toPlaylist(body.playlist),
      songs: toSongs(body.playlist.entry),
    };
  }

  async createPlaylist(name: string, songIds: string[]): Promise<Playlist> {
    const body = await this.change('createPlaylist', {
      name,
      songId: songIds.slice(0, IDS_PER_CALL),
    });
    let made = body.playlist && this.toPlaylist(body.playlist);
    if (!made) {
      // Before version 1.14 the reply was empty.
      const same = (await this.playlists()).filter((one) => one.name === name);
      made = same[same.length - 1];
      if (!made) {
        throw strangeReply();
      }
    }
    if (songIds.length > IDS_PER_CALL) {
      await this.addToPlaylist(made.id, songIds.slice(IDS_PER_CALL));
    }
    return {...made, songCount: songIds.length};
  }

  /**
   * Who may see the playlist, to send along with a change. Ampache 8.5 otherwise
   * makes it private on an update, and public when its songs are reordered.
   */
  private async visibility(id: string): Promise<{public?: string}> {
    if (this.profile.product !== 'Ampache') {
      return {};
    }
    const seen = (await this.get('getPlaylist', {id})).playlist?.public;
    return seen === undefined ? {} : {public: String(bool(seen))};
  }

  async addToPlaylist(id: string, songIds: string[]): Promise<void> {
    const seen = await this.visibility(id);
    for (const songIdToAdd of chunks(songIds, IDS_PER_CALL)) {
      await this.change('updatePlaylist', {playlistId: id, songIdToAdd, ...seen});
    }
  }

  /** The ids now in the playlist, once `song` is known to be on row `at`. */
  private async idsWith(id: string, song: Song, at: number): Promise<string[]> {
    const ids = (await this.playlist(id)).songs.map((one) => one.id);
    if (ids[at] !== song.id) {
      throw playlistChanged();
    }
    return ids;
  }

  async removeFromPlaylist(id: string, song: Song, at: number): Promise<void> {
    await this.idsWith(id, song, at);
    // Ampache 8.5 takes a plain 0 for nothing sent: it says ok and removes nothing.
    const row = at === 0 && this.profile.product === 'Ampache' ? '00' : at;
    await this.change('updatePlaylist', {playlistId: id, songIndexToRemove: row, ...(await this.visibility(id))});
  }

  async movePlaylistSong(id: string, song: Song, at: number, to: number): Promise<void> {
    const ids = await this.idsWith(id, song, at);
    if (to < 0 || to >= ids.length) {
      throw playlistChanged();
    }
    // There is no request for moving, only for the whole list at once. In pieces,
    // a lost connection would lose songs, so a long one needs a server that takes forms.
    if (ids.length > IDS_PER_CALL && !this.has('formPost')) {
      throw new ServerError('unsupported', `Your music server can only reorder playlists of up to ${IDS_PER_CALL} songs.`);
    }
    ids.splice(to, 0, ...ids.splice(at, 1));
    const seen = await this.visibility(id);
    await this.change('createPlaylist', {playlistId: id, songId: ids});
    if (seen.public) {
      await this.change('updatePlaylist', {playlistId: id, ...seen});
    }
  }

  async renamePlaylist(id: string, name: string): Promise<void> {
    await this.change('updatePlaylist', {playlistId: id, name, ...(await this.visibility(id))});
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.change('deletePlaylist', {id});
  }

  async findSongs(title: string, artist: string): Promise<Song[]> {
    for (const words of [`${title} ${artist}`, title]) {
      const {searchResult3} = await this.get('search3', {
        query: words, artistCount: 0, albumCount: 0, songCount: FIND,
      });
      const songs = toSongs(searchResult3?.song);
      if (songs.length) {
        return songs;
      }
    }
    return [];
  }

  async search(text: string, limit: number) {
    if (!text.trim()) {
      return {artists: [], albums: [], songs: []};
    }
    const count = Math.min(limit, MAX_PAGE);
    const found =
      (
        await this.get('search3', {
          query: text.trim(),
          artistCount: count,
          albumCount: count,
          songCount: count,
        })
      ).searchResult3 ?? {};
    return {
      artists: list(found.artist).map(toArtist),
      albums: list(found.album).map(toAlbum),
      songs: toSongs(found.song),
    };
  }

  async setFavorite(
    kind: 'artist' | 'album' | 'song',
    id: string,
    on: boolean,
  ): Promise<void> {
    await this.change(on ? 'star' : 'unstar', {
      [kind === 'song' ? 'id' : `${kind}Id`]: id,
    });
    if (kind === 'song') {
      this.starred = undefined;
    } else if (kind === 'artist') {
      this.artistList = undefined;
    }
  }

  similar(song: Song, limit: number): Promise<Song[]> {
    const sources: Array<(count: number) => Promise<Song[]>> = [];
    if (this.has('sonicSimilarity')) {
      sources.push(async (count) =>
        toSongs(
          list(
            (await this.get('getSonicSimilarTracks', {id: song.id, count}))
              .sonicMatch,
          ).map((match) => match.entry ?? {}),
        ),
      );
    }
    sources.push(async (count) =>
      toSongs(
        (await this.get('getSimilarSongs', {id: song.id, count})).similarSongs
          ?.song,
      ),
    );
    if (song.artistId) {
      sources.push(async (count) =>
        toSongs(
          (await this.get('getSimilarSongs2', {id: song.artistId, count}))
            .similarSongs2?.song,
        ),
      );
    }
    if (song.genre) {
      sources.push(async (count) =>
        toSongs(
          (await this.get('getRandomSongs', {size: count, genre: song.genre}))
            .randomSongs?.song,
        ),
      );
    }
    return collectSimilar(song, limit, sources);
  }

  async lyrics(song: Song): Promise<LyricLine[]> {
    try {
      if (this.has('songLyrics')) {
        const body = await this.get('getLyricsBySongId', {id: song.id});
        const all = list(body.lyricsList?.structuredLyrics);
        const best = all.find((one) => bool(one.synced)) ?? all[0];
        if (best) {
          // A positive offset means the words should show sooner.
          const offset = num(best.offset) ?? 0;
          return list(best.line).map((line) => {
            const start = bool(best.synced) ? num(line.start) : undefined;
            const text = str(line.value) ?? '';
            return start === undefined
              ? {text}
              : {atMs: Math.max(0, start - offset), text};
          });
        }
        return [];
      }
      const body = await this.get('getLyrics', {
        artist: song.artist,
        title: song.title,
      });
      return plainLyrics(body.lyrics?.value);
    } catch (error) {
      if (
        error instanceof ServerError &&
        (error.reason === 'notFound' || error.reason === 'unsupported')
      ) {
        return [];
      }
      throw error;
    }
  }

  stream(
    song: Song,
    direct: (codec: string, container: string) => boolean,
  ): StreamSource {
    // The sign-in has to be in the address: the family has no header for it.
    return direct(song.codec, song.container)
      ? {
          url: route(this.url('stream', {id: song.id, format: 'raw'})),
          codec: song.codec,
          container: song.container,
          converted: false,
        }
      : {
          url: route(
            this.url('stream', {
              id: song.id,
              format: 'mp3',
              maxBitRate: convertedRate(song.bitRate),
            }),
          ),
          codec: 'mp3',
          container: 'mp3',
          converted: true,
        };
  }

  artUrl(artId: string, size: number): string {
    return route(this.url('getCoverArt', {id: artId, size}));
  }

  async portrait(artistId: string): Promise<string | undefined> {
    // Navidrome gives every artist a picture, and a grey stand-in is worse than the cover.
    if (/navidrome/i.test(this.profile.product)) {
      return undefined;
    }
    const {artId} = toArtist((await this.get('getArtist', {id: artistId})).artist ?? {});
    return artId && this.artUrl(artId, 800);
  }

  /** The family only has portraits, no wide pictures. */
  async fanArt(): Promise<string[]> {
    return [];
  }

  async report(e: {
    song: Song;
    type: 'start' | 'progress' | 'pause' | 'stop';
    positionMs: number;
    playedMs: number;
  }): Promise<void> {
    const {id, durationMs} = e.song;
    if (e.type === 'start') {
      this.counted.delete(id);
      this.startedAt.set(id, Date.now());
      // Airsonic counts even a "now playing" notice as a play, and servers
      // that do not say who they are might be Airsonic.
      if (!['Airsonic', 'Subsonic'].includes(this.profile.product)) {
        await this.change('scrobble', {id, submission: false});
      }
      return;
    }
    const enough =
      e.playedMs >= 240000 || (durationMs > 0 && e.playedMs >= durationMs / 2);
    if (enough && !this.counted.has(id)) {
      this.counted.add(id);
      try {
        await this.change('scrobble', {
          id,
          submission: true,
          time: this.startedAt.get(id) ?? Date.now() - e.playedMs,
        });
      } catch (error) {
        this.counted.delete(id);
        throw error;
      }
    }
    if (e.type === 'stop') {
      this.startedAt.delete(id);
    }
  }

  /** Nothing to end on the server: these sign-ins have no session. */
  async signOut(): Promise<void> {}
}

/** Some servers, like Gonic, send the file as it is unless the limit is below its own rate. */
const convertedRate = (own?: number): number =>
  own === undefined ? 320 : Math.min(320, Math.max(64, own - 1));

const refused = (product: string, key: boolean, code?: number): ServerError => {
  if (key) {
    return new ServerError(
      'auth',
      'The server did not accept that key. Check it and try again.',
    );
  }
  if (product === 'LMS') {
    return new ServerError(
      'auth',
      'LMS needs an API key instead of your password. Make one in the LMS settings on a computer or phone.',
    );
  }
  if (product === 'Ampache') {
    return new ServerError(
      'auth',
      'Ampache did not accept that. It does not allow your normal password here: use an API key, or the separate Subsonic password from your Ampache account.',
    );
  }
  if (code === 41 || code === 42) {
    return new ServerError(
      'auth',
      'The server did not accept that. Check the name and password. If they are right, this account cannot be used by music apps: ask the person who runs the server for a local account.',
    );
  }
  return new ServerError('auth', 'That name or password is not right.');
};

export const signInSubsonic = async (
  server: FoundServer,
  creds: Credentials,
): Promise<ServerProfile> => {
  const key = creds.type === 'apiKey';
  let secret: ServerProfile['secret'];
  if (creds.type === 'apiKey') {
    secret = {type: 'apiKey', key: creds.key.trim()};
  } else {
    const salt = randomText(16);
    secret = {type: 'saltToken', salt, token: md5(creds.password + salt)};
  }
  const profile: ServerProfile = {
    id: '',
    kind: 'subsonic',
    product: server.product,
    baseUrl: server.baseUrl,
    serverId: server.serverId,
    userName: creds.type === 'password' ? creds.userName.trim() : '',
    deviceId: await getDeviceId(),
    secret,
    extensions: [],
  };
  const client = new SubsonicServer(profile, true);
  // Not repeated on a network failure: Navidrome blocks repeated bad tries.
  const body = await client.envelope('ping', {}, false);
  if (body.error || body.status !== 'ok') {
    const code = num(body.error?.code);
    const [major, minor] = String(body.version ?? '')
      .split('.')
      .map(Number);
    if (code === 30 || (major === 1 && minor < 13)) {
      throw new ServerError(
        'unsupported',
        'This server is too old for Astra Afterglow. Update it, then try again.',
      );
    }
    if (code !== undefined && code >= 40 && code <= 44) {
      throw refused(server.product, key, code);
    }
    throw envelopeError(body);
  }
  if (bool(body.openSubsonic)) {
    try {
      const reply = await client.envelope(
        'getOpenSubsonicExtensions',
        {},
        true,
      );
      profile.extensions = list(reply.openSubsonicExtensions)
        .map((one) => str(one.name))
        .filter((name): name is string => !!name);
    } catch {
      // Everything still works, only with fewer extras.
    }
  }
  if (key) {
    try {
      const reply = await client.envelope('tokenInfo', {}, true);
      profile.userName = str(reply.tokenInfo?.username) ?? '';
    } catch {
      // Only the name shown in Settings is missing.
    }
  }
  profile.id = profileId(
    'subsonic',
    server.baseUrl,
    profile.userName || (secret.type === 'apiKey' ? secret.key : ''),
  );
  return profile;
};
