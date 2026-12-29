/** Jellyfin and Emby: same ancestor, so one client with the differences marked. */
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
  ServerKind,
  ServerProfile,
  Song,
  StreamSource,
} from '../core/types';
import {query, request, send, sleep, statusError, strangeReply} from './http';
import {route} from './route';
import type {Params, Raw, SendOptions} from './http';
import {
  CLIENT,
  CLIENT_VERSION,
  MAX_PAGE,
  audioFormat,
  chunks,
  collectSimilar,
  playlistChanged,
  getDeviceId,
  list,
  num,
  plainText,
  profileId,
  randomText,
  str,
} from './shared';

const TICKS_PER_MS = 10000;

/**
 * Jellyfin 12 turned off X-Emby-Token and api_key, so it only ever gets the
 * Authorization header. Emby wants its own scheme word and token header.
 */
const authHeaders = (
  kind: ServerKind,
  deviceId: string,
  token?: string,
): Record<string, string> => {
  const app = `Client="${CLIENT}", Device="Browser", DeviceId="${deviceId}", Version="${CLIENT_VERSION}"`;
  if (kind === 'emby') {
    return {
      Authorization: `Emby ${app}`,
      ...(token ? {'X-Emby-Token': token} : {}),
    };
  }
  return {
    Authorization: `MediaBrowser ${app}${token ? `, Token="${token}"` : ''}`,
  };
};

const parse = (text: string): any => {
  if (!text) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw strangeReply();
  }
};

const ticks = (value: unknown): number | undefined => {
  const n = num(value);
  return n === undefined ? undefined : Math.round(n / TICKS_PER_MS);
};

/** Pictures are named "item:tag"; the tag changes with the picture. */
const art = (id: unknown, tag: unknown): string | undefined =>
  str(id) && str(tag) ? `${id}:${tag}` : undefined;

const toArtist = (raw: Raw): Artist => ({
  id: String(raw.Id),
  name: str(raw.Name) ?? 'Unknown artist',
  albumCount: num(raw.AlbumCount) ?? num(raw.ChildCount),
  artId: art(raw.Id, raw.ImageTags?.Primary),
  favorite: raw.UserData?.IsFavorite === true,
});

const toAlbum = (raw: Raw): Album => {
  const artist = list(raw.AlbumArtists)[0] ?? list(raw.ArtistItems)[0];
  return {
    id: String(raw.Id),
    name: str(raw.Name) ?? 'Unknown album',
    artist: str(raw.AlbumArtist) ?? str(artist?.Name) ?? 'Unknown artist',
    artistId: str(artist?.Id),
    year: num(raw.ProductionYear),
    songCount: num(raw.ChildCount),
    durationMs: ticks(raw.RunTimeTicks),
    genre: str(list(raw.Genres)[0]),
    artId: art(raw.Id, raw.ImageTags?.Primary),
    favorite: raw.UserData?.IsFavorite === true,
  };
};

const toSong = (raw: Raw): Song => {
  const streams = list(raw.MediaStreams ?? raw.MediaSources?.[0]?.MediaStreams);
  const audio = streams.find((stream) => stream.Type === 'Audio');
  const {codec, container} = audioFormat(
    raw.Container ?? raw.MediaSources?.[0]?.Container ?? audio?.Codec ?? 'mp3',
    audio?.Codec,
  );
  const artist = list(raw.ArtistItems)[0] ?? list(raw.AlbumArtists)[0];
  const trackDb = num(raw.NormalizationGain);
  const albumDb = num(raw.AlbumNormalizationGain);
  return {
    id: String(raw.Id),
    title: str(raw.Name) ?? 'Unknown song',
    artist:
      list(raw.Artists).join(', ') ||
      str(artist?.Name) ||
      str(raw.AlbumArtist) ||
      'Unknown artist',
    artistId: str(artist?.Id),
    album: str(raw.Album) ?? '',
    albumId: str(raw.AlbumId),
    track: num(raw.IndexNumber),
    disc: num(raw.ParentIndexNumber),
    durationMs: ticks(raw.RunTimeTicks) ?? 0,
    codec,
    container,
    channels: num(audio?.Channels),
    genre: str(list(raw.Genres)[0]),
    // The album's picture first: a whole album then shares one download.
    artId:
      art(raw.AlbumId, raw.AlbumPrimaryImageTag) ??
      art(raw.Id, raw.ImageTags?.Primary),
    favorite: raw.UserData?.IsFavorite === true,
    gain:
      trackDb === undefined && albumDb === undefined
        ? undefined
        : {trackDb, albumDb},
  };
};

const toPlaylist = (raw: Raw): Playlist => ({
  id: String(raw.Id),
  name: str(raw.Name) ?? 'Playlist',
  songCount: num(raw.ChildCount),
  durationMs: ticks(raw.RunTimeTicks),
  artId: art(raw.Id, raw.ImageTags?.Primary),
  editable: raw.CanDelete !== false,
});

const SORTS: Record<'name' | 'artist' | 'newest' | 'random', Params> = {
  name: {SortBy: 'SortName'},
  artist: {SortBy: 'AlbumArtist,SortName'},
  newest: {SortBy: 'DateCreated,SortName', SortOrder: 'Descending'},
  random: {SortBy: 'Random'},
};
/** One picture kind only: the default adds a blur code for every picture. */
const LIGHT = {EnableImageTypes: 'Primary', ImageTypeLimit: 1};
/** MediaStreams tells AAC from Apple Lossless; the container alone cannot. */
/** Servers and proxies commonly refuse an address over 8 KB, and an id takes 35 bytes of it. */
const MAX_GENRE_IDS = 180;

/**
 * Many files carry "Rock;Pop;17" as one tag, which Jellyfin lists as a genre of
 * its own. Each part becomes a genre that covers every tag it appears in.
 */
export function splitGenres(tags: {id: string; name: string}[]): Genre[] {
  const parts = new Map<string, {name: string; tags: {id: string; name: string}[]}>();
  tags.forEach((tag) => {
    const names = tag.name.split(';').map((name) => name.trim());
    const plain = names.length === 1;
    new Set(names.filter((name) => name && (plain || !/^\d+$/.test(name)))).forEach((name) => {
      const key = name.toLowerCase();
      const part = parts.get(key);
      if (!part) {
        parts.set(key, {name, tags: [tag]});
        return;
      }
      if (plain) {
        part.name = name;
      }
      if (!part.tags.includes(tag)) {
        part.tags.push(tag);
      }
    });
  });
  return [...parts.values()]
    .map((part) => {
      // Shorter tags sit on more songs, so those are kept if there are too many.
      const kept = part.tags.sort((a, b) => a.name.length - b.name.length).slice(0, MAX_GENRE_IDS);
      return {id: part.name, name: part.name, ids: kept.map((tag) => tag.id)};
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
const genreFilter = (genre?: Genre): Params =>
  genre?.ids ? {GenreIds: genre.ids.join(',')} : {Genres: genre?.name};

const SONG_FIELDS = {Fields: 'MediaStreams,Genres', ...LIGHT};
const ALBUM_FIELDS = {Fields: 'Genres,ChildCount', ...LIGHT};
const PLAYED_SONGS = 300;
const FIND = 60;
const IDS_PER_CALL = 100;

export class MediaBrowserServer implements MusicServer {
  private sessions = new Map<string, string>();

  renamePlaylist?: (id: string, name: string) => Promise<void>;

  constructor(readonly profile: ServerProfile) {
    // Emby can only rename by sending every detail of the playlist back, which may lose some.
    if (!this.emby) {
      this.renamePlaylist = async (id, name) => {
        await this.post(`/Playlists/${id}`, {}, {Name: name});
      };
    }
  }

  async canSetGenre(): Promise<boolean> {
    const {userId} = this.profile;
    return (await this.get(`/Users/${userId}`)).Policy?.IsAdministrator === true;
  }

  async setGenre(id: string, genre: string): Promise<boolean> {
    if (!id) {
      throw statusError(404);
    }
    // The server takes the whole item back: whatever is left out would be lost.
    const raw = await this.get(`/Users/${this.profile.userId}/Items/${id}`);
    if (list(raw.Genres).length > 0 || list(raw.GenreItems).length > 0) {
      return false;
    }
    const genres = this.emby ? {GenreItems: [{Name: genre}]} : {Genres: [genre]};
    await this.post(`/Items/${id}`, {}, {...raw, ...genres});
    return true;
  }

  private get emby(): boolean {
    return this.profile.kind === 'emby';
  }

  private headers(): Record<string, string> {
    const {kind, deviceId, secret} = this.profile;
    return authHeaders(
      kind,
      deviceId,
      secret.type === 'token'
        ? secret.token
        : secret.type === 'apiKey'
        ? secret.key
        : undefined,
    );
  }

  private url(path: string, params: Params = {}): string {
    const text = query(params);
    return `${this.profile.baseUrl}${path}${text ? `?${text}` : ''}`;
  }

  private async call(
    path: string,
    params: Params,
    options: SendOptions & {read: boolean},
  ): Promise<any> {
    const reply = await request(this.url(path, params), {
      ...options,
      headers: {...this.headers(), ...options.headers},
    });
    if (reply.status >= 400) {
      throw statusError(reply.status);
    }
    return options.read ? parse(reply.text) : reply.text;
  }

  private async get(path: string, params: Params = {}, options: Pick<SendOptions, 'optional'> = {}): Promise<Raw> {
    const body = await this.call(path, params, {...options, read: true});
    if (!body || typeof body !== 'object') {
      throw strangeReply();
    }
    return body;
  }

  private async post(
    path: string,
    params: Params = {},
    body?: Raw,
  ): Promise<string> {
    return this.call(path, params, {
      read: false,
      method: 'POST',
      headers: body ? {'Content-Type': 'application/json'} : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  private async page<T>(
    path: string,
    params: Params,
    offset: number,
    limit: number,
    map: (raw: Raw) => T,
  ): Promise<Page<T>> {
    const size = Math.min(limit, MAX_PAGE);
    const body = await this.get(path, {
      ...params,
      UserId: this.profile.userId,
      StartIndex: offset,
      Limit: size,
      // Counting everything is slow on a big library; once is enough.
      EnableTotalRecordCount: this.emby || offset === 0 ? undefined : false,
    });
    const raw = list(body.Items);
    // 0 can also mean the server did not count.
    const total =
      offset === 0 ? num(body.TotalRecordCount) || undefined : undefined;
    return {
      items: raw.map(map),
      total,
      hasMore:
        total === undefined ? raw.length >= size : offset + raw.length < total,
    };
  }

  private items<T>(
    type: 'MusicAlbum' | 'Audio' | 'Playlist',
    params: Params,
    offset: number,
    limit: number,
    map: (raw: Raw) => T,
  ): Promise<Page<T>> {
    return this.page(
      this.emby ? `/Users/${this.profile.userId}/Items` : '/Items',
      {IncludeItemTypes: type, Recursive: true, ...params},
      offset,
      limit,
      map,
    );
  }

  private async item(id: string, fields: string): Promise<Raw> {
    // An empty id would match the whole library.
    if (!id) {
      throw statusError(404);
    }
    // Emby finds no album when it is asked for by Ids alone.
    if (this.emby) {
      return this.get(`/Users/${this.profile.userId}/Items/${id}`, {Fields: fields});
    }
    const body = await this.get('/Items', {Ids: id, UserId: this.profile.userId, Fields: fields});
    const [raw] = list(body.Items);
    if (!raw) {
      throw statusError(404);
    }
    return raw;
  }

  artists(offset: number, limit: number): Promise<Page<Artist>> {
    return this.page(
      '/Artists/AlbumArtists',
      {SortBy: 'SortName', Recursive: true, Fields: 'ChildCount', ...LIGHT},
      offset,
      limit,
      toArtist,
    );
  }

  /** Everything there is: servers send at most one page at a time. */
  private async all<T>(
    type: 'MusicAlbum' | 'Audio' | 'Playlist',
    params: Params,
    map: (raw: Raw) => T,
  ): Promise<T[]> {
    const found: T[] = [];
    let more = true;
    while (more) {
      const page = await this.items(type, params, found.length, MAX_PAGE, map);
      page.items.forEach((one) => found.push(one));
      more = page.hasMore && page.items.length > 0;
    }
    return found;
  }

  async artist(id: string) {
    const albumsBy = (filter: Params) =>
      this.all(
        'MusicAlbum',
        {
          ...filter,
          ...ALBUM_FIELDS,
          SortBy: 'ProductionYear,SortName',
          SortOrder: 'Descending',
        },
        toAlbum,
      );
    const raw = await this.item(id, 'Overview');
    // Emby documents only ArtistIds, and ignores filters it does not know.
    let albums = await albumsBy(
      this.emby ? {ArtistIds: id} : {AlbumArtistIds: id},
    );
    if (!albums.length && !this.emby) {
      albums = await albumsBy({ArtistIds: id});
    }
    return {
      artist: {...toArtist(raw), albumCount: albums.length},
      albums,
      bio: plainText(raw.Overview),
    };
  }

  async topSongs(artist: Artist, limit: number): Promise<Song[]> {
    if (!artist.id) {
      return [];
    }
    // These servers only know what this person has played, so a new library
    // falls through to rating and then the newest music.
    const page = await this.items(
      'Audio',
      {
        ...SONG_FIELDS,
        ArtistIds: artist.id,
        SortBy: 'PlayCount,CommunityRating,PremiereDate',
        SortOrder: 'Descending',
      },
      0,
      limit,
      toSong,
    );
    return page.items;
  }

  async albums(q: {
    sort: AlbumSort;
    genre?: Genre;
    favorite?: boolean;
    offset: number;
    limit: number;
  }): Promise<Page<Album>> {
    const filter: Params = {
      ...genreFilter(q.genre),
      IsFavorite: q.favorite || undefined,
    };
    if (q.sort === 'recent' || q.sort === 'frequent') {
      return this.playedAlbums(q.sort, filter, q.offset, q.limit);
    }
    const page = await this.items(
      'MusicAlbum',
      {...filter, ...ALBUM_FIELDS, ...SORTS[q.sort]},
      q.sort === 'random' ? 0 : q.offset,
      q.limit,
      toAlbum,
    );
    return q.sort === 'random' ? {...page, hasMore: false} : page;
  }

  /** Plays are kept on songs, not albums, so work back from the songs. */
  private async playedAlbums(
    sort: 'recent' | 'frequent',
    filter: Params,
    offset: number,
    limit: number,
  ): Promise<Page<Album>> {
    const songs = await this.items(
      'Audio',
      {
        Filters: 'IsPlayed',
        SortBy: sort === 'recent' ? 'DatePlayed' : 'PlayCount',
        SortOrder: 'Descending',
        EnableImages: false,
        EnableUserData: false,
      },
      0,
      PLAYED_SONGS,
      (raw) => str(raw.AlbumId),
    );
    const ids = songs.items.filter(
      (id, index, all): id is string => !!id && all.indexOf(id) === index,
    );
    const wanted = ids.slice(offset, offset + Math.min(limit, IDS_PER_CALL));
    const hasMore = offset + wanted.length < ids.length;
    if (!wanted.length) {
      return {items: [], hasMore: false};
    }
    const {items} = await this.items(
      'MusicAlbum',
      {...filter, ...ALBUM_FIELDS, Ids: wanted.join(',')},
      0,
      wanted.length,
      toAlbum,
    );
    return {
      items: items.sort((a, b) => wanted.indexOf(a.id) - wanted.indexOf(b.id)),
      hasMore,
    };
  }

  async album(id: string) {
    const raw = await this.item(id, 'Genres,ChildCount');
    const items = await this.all(
      'Audio',
      {
        ...SONG_FIELDS,
        ParentId: id,
        SortBy: 'ParentIndexNumber,IndexNumber,SortName',
      },
      toSong,
    );
    const albumDb = num(raw.NormalizationGain);
    return {
      album: {...toAlbum(raw), songCount: items.length},
      songs:
        albumDb === undefined
          ? items
          : items.map((song) => ({
              ...song,
              gain: {...song.gain, albumDb: song.gain?.albumDb ?? albumDb},
            })),
    };
  }

  async songs(q: {
    genre?: Genre;
    favorite?: boolean;
    random?: boolean;
    offset: number;
    limit: number;
  }): Promise<Page<Song>> {
    const page = await this.items(
      'Audio',
      {
        ...SONG_FIELDS,
        ...genreFilter(q.genre),
        IsFavorite: q.favorite || undefined,
        SortBy: q.random ? 'Random' : 'SortName',
      },
      q.random ? 0 : q.offset,
      q.limit,
      toSong,
    );
    return q.random ? {...page, hasMore: false} : page;
  }

  async genres(): Promise<Genre[]> {
    const body = await this.get('/MusicGenres', {
      UserId: this.profile.userId,
      SortBy: 'SortName',
      Recursive: true,
      EnableImages: false,
    });
    const found = list(body.Items)
      .filter((raw) => str(raw.Name))
      .map((raw) => ({id: String(raw.Id), name: String(raw.Name)}));
    return this.profile.kind === 'jellyfin' ? splitGenres(found) : found;
  }

  async playlists(): Promise<Playlist[]> {
    return this.all(
      'Playlist',
      {
        // Emby answers this one with every folder it has.
        MediaTypes: this.emby ? undefined : 'Audio',
        SortBy: 'SortName',
        Fields: 'ChildCount,CanDelete',
        ...LIGHT,
      },
      this.toPlaylist,
    );
  }

  /** Emby says its playlists cannot be deleted, and then deletes them. */
  private toPlaylist = (raw: Raw): Playlist => ({
    ...toPlaylist(raw),
    ...(this.emby ? {editable: true} : {}),
  });

  async playlist(id: string) {
    const raw = await this.item(id, 'ChildCount,CanDelete');
    const songs: Song[] = [];
    let more = true;
    let offset = 0;
    while (more) {
      const page = await this.page(
        `/Playlists/${id}/Items`,
        SONG_FIELDS,
        offset,
        MAX_PAGE,
        (one) => (one.Type === 'Audio' ? toSong(one) : null),
      );
      page.items.forEach((song) => song && songs.push(song));
      offset += page.items.length;
      more = page.hasMore && page.items.length > 0;
    }
    return {playlist: {...this.toPlaylist(raw), songCount: songs.length}, songs};
  }

  async createPlaylist(name: string, songIds: string[]): Promise<Playlist> {
    const first = songIds.slice(0, IDS_PER_CALL);
    const reply = parse(
      this.emby
        ? await this.post('/Playlists', {
            Name: name,
            Ids: first.join(','),
            MediaType: 'Audio',
            UserId: this.profile.userId,
          })
        : await this.post(
            '/Playlists',
            {},
            {
              Name: name,
              Ids: first,
              UserId: this.profile.userId,
              MediaType: 'Audio',
              // Jellyfin otherwise shares new playlists with everyone.
              IsPublic: false,
            },
          ),
    );
    const id = str(reply?.Id);
    if (!id) {
      throw strangeReply();
    }
    if (songIds.length > IDS_PER_CALL) {
      await this.addToPlaylist(id, songIds.slice(IDS_PER_CALL));
    }
    return {id, name, songCount: songIds.length, editable: true};
  }

  async addToPlaylist(id: string, songIds: string[]): Promise<void> {
    for (const ids of chunks(songIds, IDS_PER_CALL)) {
      await this.post(`/Playlists/${id}/Items`, {
        Ids: ids.join(','),
        UserId: this.profile.userId,
      });
    }
  }

  /** The playlist's songs as they are now. `place` counts everything in it, videos too. */
  private async entries(id: string): Promise<{id: string; entry?: string; place: number}[]> {
    const all: Raw[] = [];
    let more = true;
    while (more) {
      const page = await this.page(`/Playlists/${id}/Items`, LIGHT, all.length, MAX_PAGE, (raw) => raw);
      all.push(...page.items);
      more = page.hasMore && page.items.length > 0;
    }
    return all
      .map((raw, place) => ({id: String(raw.Id), entry: str(raw.PlaylistItemId), place, type: raw.Type}))
      .filter((one) => one.type === 'Audio');
  }

  async removeFromPlaylist(id: string, song: Song, at: number): Promise<void> {
    const row = (await this.entries(id))[at];
    if (row?.id !== song.id || !row.entry) {
      throw playlistChanged();
    }
    await this.call(`/Playlists/${id}/Items`, {EntryIds: row.entry}, {read: false, method: 'DELETE'});
  }

  async movePlaylistSong(id: string, song: Song, at: number, to: number): Promise<void> {
    const rows = await this.entries(id);
    const row = rows[at];
    if (row?.id !== song.id || !row.entry || !rows[to]) {
      throw playlistChanged();
    }
    await this.post(`/Playlists/${id}/Items/${row.entry}/Move/${rows[to].place}`);
  }

  async deletePlaylist(id: string): Promise<void> {
    // The same request would delete an album's files, so make sure of what this is.
    if ((await this.item(id, 'CanDelete')).Type !== 'Playlist') {
      throw statusError(404);
    }
    await this.call(`/Items/${id}`, {}, {read: false, method: 'DELETE'});
  }

  async findSongs(title: string, artist: string): Promise<Song[]> {
    const find = async (SearchTerm: string, more: Params = {}) =>
      (await this.items('Audio', {SearchTerm, ...more, ...SONG_FIELDS}, 0, FIND, toSong)).items;
    const found = await find(title);
    // The search looks at titles only, and there can be hundreds called "Home".
    if (found.length > 0 && found.length < FIND) {
      return found;
    }
    // Nothing found is often one odd apostrophe, so ask for the longest word instead.
    const word = title.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || title;
    return found.concat(await find(found.length ? title : word, {Artists: artist}));
  }

  async search(text: string, limit: number) {
    const SearchTerm = text.trim();
    if (!SearchTerm) {
      return {artists: [], albums: [], songs: []};
    }
    const [artists, albums, songs] = await Promise.all([
      this.page('/Artists', {SearchTerm, ...LIGHT}, 0, limit, toArtist),
      this.items(
        'MusicAlbum',
        {SearchTerm, ...ALBUM_FIELDS},
        0,
        limit,
        toAlbum,
      ),
      this.items('Audio', {SearchTerm, ...SONG_FIELDS}, 0, limit, toSong),
    ]);
    return {artists: artists.items, albums: albums.items, songs: songs.items};
  }

  async setFavorite(
    _kind: 'artist' | 'album' | 'song',
    id: string,
    on: boolean,
  ): Promise<void> {
    const {userId} = this.profile;
    const options = {read: false, method: on ? 'POST' : 'DELETE'};
    const older = `/Users/${userId}/FavoriteItems/${id}`;
    if (this.emby) {
      await this.call(older, {}, options);
      return;
    }
    try {
      await this.call(`/UserFavoriteItems/${id}`, {userId}, options);
    } catch (error) {
      // Jellyfin before 10.9 has only the older path.
      if (!(error instanceof ServerError) || error.reason !== 'notFound') {
        throw error;
      }
      await this.call(older, {}, options);
    }
  }

  similar(song: Song, limit: number): Promise<Song[]> {
    const sources = [
      // Becomes a sonic match by itself when the server has AudioMuse-AI.
      async (count: number) =>
        list(
          (
            await this.get(`/Items/${song.id}/InstantMix`, {
              ...SONG_FIELDS,
              UserId: this.profile.userId,
              Limit: count,
            })
          ).Items,
        ).map(toSong),
    ];
    const {genre} = song;
    if (genre) {
      sources.push(
        async (count) =>
          (
            await this.songs({
              genre: {id: genre, name: genre},
              random: true,
              offset: 0,
              limit: count,
            })
          ).items,
      );
    }
    return collectSimilar(song, limit, sources);
  }

  async lyrics(song: Song): Promise<LyricLine[]> {
    if (this.emby) {
      return [];
    }
    try {
      const body = await this.get(`/Audio/${song.id}/Lyrics`, {}, {optional: true});
      return list(body.Lyrics).map((line) => {
        const atMs = ticks(line.Start);
        const text = str(line.Text) ?? '';
        return atMs === undefined ? {text} : {atMs, text};
      });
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
    const headers = this.headers();
    return direct(song.codec, song.container)
      ? {
          url: route(this.url(`/Audio/${song.id}/stream`, {static: true})),
          headers,
          codec: song.codec,
          container: song.container,
          converted: false,
        }
      : {
          url: route(
            this.url(`/Audio/${song.id}/stream.mp3`, {
              AudioCodec: 'mp3',
              AudioBitRate: 320000,
              MaxAudioChannels: 2,
              // With it, Emby 4.10 refuses to convert anything.
              DeviceId: this.emby ? undefined : this.profile.deviceId,
            }),
          ),
          headers,
          codec: 'mp3',
          container: 'mp3',
          converted: true,
        };
  }

  /** No token: both servers serve pictures without one, so none can leak. */
  artUrl(artId: string, size: number): string {
    const [id, tag] = artId.split(':');
    return route(
      this.url(`/Items/${id}/Images/Primary`, {
        maxWidth: size,
        maxHeight: size,
        quality: 75,
        tag,
      }),
    );
  }

  async portrait(artistId: string): Promise<string | undefined> {
    const {artId} = toArtist(await this.item(artistId, 'Overview'));
    return artId && this.artUrl(artId, 800);
  }

  async fanArt(artistId: string): Promise<string[]> {
    const raw = await this.item(artistId, 'Overview');
    return list(raw.BackdropImageTags)
      .slice(0, 10)
      .map((tag, index) =>
        route(
          this.url(`/Items/${raw.Id}/Images/Backdrop/${index}`, {
            // 2 MB decoded, against 7.9 at 1920, and the player fades between two.
            maxWidth: 960,
            quality: 75,
            tag: String(tag),
          }),
        ),
      );
  }

  async report(e: {
    song: Song;
    type: 'start' | 'progress' | 'pause' | 'stop';
    positionMs: number;
    playedMs: number;
  }): Promise<void> {
    const {id} = e.song;
    if (e.type === 'start' || !this.sessions.has(id)) {
      this.sessions.set(id, randomText(20));
    }
    const path =
      e.type === 'start'
        ? '/Sessions/Playing'
        : e.type === 'stop'
        ? '/Sessions/Playing/Stopped'
        : '/Sessions/Playing/Progress';
    const body = {
      ItemId: id,
      MediaSourceId: id,
      PlaySessionId: this.sessions.get(id),
      PositionTicks: Math.round(e.positionMs) * TICKS_PER_MS,
      IsPaused: e.type === 'pause',
      CanSeek: true,
      PlayMethod: 'DirectPlay',
    };
    if (e.type === 'stop') {
      this.sessions.delete(id);
    }
    await this.post(path, {}, body);
  }

  async signOut(): Promise<void> {
    try {
      // The person may be signing out of a server that is not the one in use.
      await this.call(
        '/Sessions/Logout',
        {},
        {
          read: false,
          method: 'POST',
          other: true,
          timeoutMs: 5000,
        },
      );
    } catch {
      // The server may be gone for good; forgetting it here must still work.
    }
  }
}

const finishSignIn = async (
  server: FoundServer,
  deviceId: string,
  raw: any,
): Promise<ServerProfile> => {
  const userId = str(raw?.User?.Id);
  const token = str(raw?.AccessToken);
  if (!userId || !token) {
    throw strangeReply();
  }
  const serverId = server.serverId ?? str(raw.ServerId);
  const profile: ServerProfile = {
    id: profileId(server.kind, serverId ?? server.baseUrl, userId),
    kind: server.kind,
    product: server.product,
    baseUrl: server.baseUrl,
    serverId,
    userId,
    userName: str(raw.User.Name) ?? '',
    deviceId,
    secret: {type: 'token', token},
    extensions: [],
  };
  if (server.kind === 'jellyfin') {
    try {
      const reply = await send(`${server.baseUrl}/AudioMuseAI/info`, {
        optional: true,
        headers: authHeaders('jellyfin', deviceId, token),
        timeoutMs: 4000,
        other: true,
      });
      if (reply.status === 200 && reply.text.trim()[0] === '{') {
        profile.extensions = ['AudioMuseAI'];
      }
    } catch {
      // Optional plugin.
    }
  }
  return profile;
};

export const signInMediaBrowser = async (
  server: FoundServer,
  creds: Credentials,
): Promise<ServerProfile> => {
  if (creds.type !== 'password') {
    throw new ServerError(
      'unsupported',
      `${server.product} needs your name and password to sign in.`,
    );
  }
  const deviceId = await getDeviceId();
  const reply = await request(`${server.baseUrl}/Users/AuthenticateByName`, {
    read: false,
    other: true,
    method: 'POST',
    headers: {
      ...authHeaders(server.kind, deviceId),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({Username: creds.userName.trim(), Pw: creds.password}),
  });
  if (reply.status === 401) {
    throw new ServerError('auth', 'That name or password is not right.');
  }
  if (reply.status === 403) {
    throw new ServerError(
      'auth',
      'This account is not allowed to sign in here. Ask the person who runs the server.',
    );
  }
  if (reply.status >= 400) {
    throw statusError(reply.status);
  }
  return finishSignIn(server, deviceId, parse(reply.text));
};

const CODE_LASTS_MS = 10 * 60 * 1000;

export const startQuickConnect = async (server: FoundServer) => {
  if (server.kind !== 'jellyfin') {
    throw new ServerError(
      'unsupported',
      'Only Jellyfin can sign in with a code.',
    );
  }
  const deviceId = await getDeviceId();
  const headers = authHeaders('jellyfin', deviceId);
  const start = await request(`${server.baseUrl}/QuickConnect/Initiate`, {
    read: false,
    other: true,
    method: 'POST',
    headers,
  });
  if (start.status === 401 || start.status === 404) {
    throw new ServerError(
      'unsupported',
      'Quick Connect is turned off on this server. Sign in with your name and password.',
    );
  }
  if (start.status >= 400) {
    throw statusError(start.status);
  }
  const begun = parse(start.text);
  const code = str(begun?.Code);
  const secret = str(begun?.Secret);
  if (!code || !secret) {
    throw strangeReply();
  }

  let cancelled = false;
  let onCancel: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => {
    onCancel = resolve;
  });
  const wait = async (): Promise<ServerProfile> => {
    const until = Date.now() + CODE_LASTS_MS;
    const expired = () =>
      new ServerError('auth', 'That code ran out. Get a new one.');
    while (Date.now() < until) {
      await Promise.race([sleep(quickConnectTiming.pollMs), stopped]);
      if (cancelled) {
        break;
      }
      let approved = false;
      try {
        const reply = await send(
          `${server.baseUrl}/QuickConnect/Connect?${query({secret})}`,
          {headers, timeoutMs: 8000, other: true},
        );
        if (reply.status === 404) {
          throw expired();
        }
        approved =
          reply.status === 200 && parse(reply.text)?.Authenticated === true;
      } catch (error) {
        // A dropped connection while someone walks to their phone is fine.
        if (error instanceof ServerError && error.reason === 'auth') {
          throw error;
        }
      }
      if (approved && !cancelled) {
        const reply = await request(
          `${server.baseUrl}/Users/AuthenticateWithQuickConnect`,
          {
            read: false,
            other: true,
            method: 'POST',
            headers: {...headers, 'Content-Type': 'application/json'},
            body: JSON.stringify({Secret: secret}),
          },
        ).catch((error) => {
          // Already approved, so a dropped connection here only needs another try.
          if (error instanceof ServerError && error.reason === 'unreachable') {
            return null;
          }
          throw error;
        });
        if (!reply) {
          continue;
        }
        if (reply.status >= 400) {
          throw expired();
        }
        return finishSignIn(server, deviceId, parse(reply.text));
      }
    }
    throw cancelled
      ? new ServerError('auth', 'Sign-in was cancelled.')
      : expired();
  };
  const done = wait();
  // A screen that has already closed will not be listening.
  done.catch(() => undefined);
  return {
    code,
    done,
    cancel: () => {
      cancelled = true;
      onCancel();
    },
  };
};

export const quickConnectTiming = {pollMs: 3000};
