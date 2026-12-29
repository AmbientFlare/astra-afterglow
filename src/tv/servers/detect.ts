import type {DetectResult, FoundServer} from '../core/types';
import {
  cleanPath,
  isPrivateHost,
  isTailscaleHost,
  originOf,
  parseAddress,
} from './address';
import type {Address} from './address';
import {NetError, query, send} from './http';
import type {Raw, Reply} from './http';
import {needsHttp} from './route';
import {bool, list, str} from './shared';
import {API, parseEnvelope, productName} from './subsonic';

const IN_FLIGHT = 4;
export const limits = {
  privateMs: 3000,
  publicMs: 8000,
  totalMs: 15000,
  /** After the first match, time for a better or second one to answer. */
  graceMs: 500,
  /** For asking a port that failed over https whether anything is there. */
  portMs: 2500,
};

const PORTS = {
  http: [80, 4533, 8096, 4747, 4040, 5082],
  https: [443, 4533, 8920, 4747, 5082],
};
const SUBSONIC_PATHS = [
  '/navidrome',
  '/music',
  '/gonic',
  '/airsonic',
  '/subsonic',
  '/ampache',
  '/lms',
];
const JELLYFIN_PATHS = ['/jellyfin', '/emby'];
const LOGIN_PAGES =
  /authelia|authentik|cloudflareaccess|cdn-cgi\/access|oauth2\/|keycloak|tinyauth|pocket-?id/i;

interface Job {
  base: string;
  /** Lower is tried, and preferred, earlier. */
  order: number;
  ask: 'both' | 'subsonic' | 'mediaBrowser';
  /** Tried when this one answers but is no music server. */
  next: Array<Pick<Job, 'base' | 'ask'>>;
  /** The typed or guessed address, not one of the common folders. */
  main: boolean;
}
interface Match {
  server: FoundServer;
  order: number;
  openSubsonic: boolean;
}

const split = (url: string) => {
  const address = parseAddress(url) as Address;
  const scheme = address.scheme ?? 'http';
  return {
    ...address,
    scheme,
    origin: originOf(scheme, address.host, address.port),
    portNumber: address.port ?? (scheme === 'https' ? 443 : 80),
  };
};
const bare = (host: string) => host.replace(/^www\./, '');

const jobsFor = ({scheme, host, port, path}: Address): Job[] => {
  const schemes: Array<'http' | 'https'> = scheme
    ? [scheme]
    : isPrivateHost(host)
    ? ['http', 'https']
    : ['https', 'http'];
  // The usual web ports first: that is where a public name answers.
  const origins = schemes.map((one) =>
    originOf(one, host, port ?? PORTS[one][0]),
  );
  if (!port) {
    schemes.forEach((one) =>
      PORTS[one].slice(1).forEach((p) => origins.push(originOf(one, host, p))),
    );
  }
  return origins.map((origin, order) => ({
    base: origin + path,
    order,
    ask: 'both',
    main: true,
    next: [
      ...(path ? [{base: origin, ask: 'both' as const}] : []),
      ...SUBSONIC_PATHS.map((p) => ({
        base: origin + p,
        ask: 'subsonic' as const,
      })),
      ...JELLYFIN_PATHS.map((p) => ({
        base: origin + p,
        ask: 'mediaBrowser' as const,
      })),
    ],
  }));
};

const PROBE_END = /\/(rest\/ping(\.view)?|system\/info\/public)\/?$/i;

/** Where the server really is, after any redirect of a probe that matched. */
const baseAfter = (reply: Reply, fallback: string): string => {
  const at = reply.url.split(/[?#]/, 1)[0];
  return PROBE_END.test(at) ? at.replace(PROBE_END, '') : fallback;
};

const readInfo = (text: string): Raw | null => {
  try {
    const body = JSON.parse(text);
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
};

/** Emby names no product, so all of its other fields must look right. */
const isEmby = (info: Raw) =>
  !info.ProductName &&
  [info.Id, info.ServerName, info.Version].every(
    (value) => typeof value === 'string' && value,
  ) &&
  /^[34]\./.test(info.Version);

class Scan {
  private queue: Job[];
  private seen = new Set<string>();
  private active = 0;
  private matches: Match[] = [];
  private over = false;
  private abort = new AbortController();
  private resolve: () => void = () => undefined;
  private grace?: ReturnType<typeof setTimeout>;
  private readonly atHome: boolean;
  private readonly deadline = Date.now() + limits.totalMs;

  // What went wrong, for the message when nothing is found.
  private answered = false;
  private login = false;
  private notes: string[] = [];
  private failed: Array<{base: string; kind: NetError['kind']}> = [];
  /** Ports that told plain http to use https. */
  private wantsHttps = new Set<number>();

  constructor(private address: Address) {
    this.atHome = isPrivateHost(address.host);
    this.queue = jobsFor(address);
    this.queue.forEach((job) => this.seen.add(job.base));
  }

  async run(): Promise<DetectResult> {
    const finished = new Promise<void>((resolve) => {
      this.resolve = resolve;
    });
    const total = setTimeout(() => this.finish(), limits.totalMs);
    this.pump();
    await finished;
    clearTimeout(total);
    clearTimeout(this.grace);
    return this.matches.length ? this.found() : this.explain();
  }

  private finish() {
    if (!this.over) {
      this.over = true;
      this.abort.abort();
      this.resolve();
    }
  }

  private pump() {
    while (!this.over && this.active < IN_FLIGHT && this.queue.length) {
      const job = this.queue.shift() as Job;
      this.active++;
      this.probe(job)
        .catch(() => undefined)
        .then(() => {
          this.active--;
          this.pump();
        });
    }
    if (!this.active && !this.queue.length) {
      this.finish();
    }
  }

  private add(match: Match) {
    if (this.over) {
      return;
    }
    this.matches.push(match);
    if (this.matches.length === 1) {
      this.grace = setTimeout(() => this.finish(), limits.graceMs);
    }
  }

  private ask(url: string): Promise<Reply> {
    return send(url, {
      timeoutMs: this.atHome ? limits.privateMs : limits.publicMs,
      signal: this.abort.signal,
      other: true,
    });
  }

  private async subsonicAt(
    base: string,
    order: number,
  ): Promise<{match: Match | null; reply: Reply}> {
    const reply = await this.ask(`${base}/rest/ping.view?${query(API)}`);
    const body = parseEnvelope(reply.text)?.body;
    return {
      reply,
      match: body
        ? {
            order,
            openSubsonic: bool(body.openSubsonic),
            server: this.server(
              'subsonic',
              productName(body),
              baseAfter(reply, base),
              {version: str(body.serverVersion)},
            ),
          }
        : null,
    };
  }

  private server(
    kind: FoundServer['kind'],
    product: string,
    baseUrl: string,
    extra: Partial<FoundServer>,
  ): FoundServer {
    const {scheme, host} = split(baseUrl);
    return {
      kind,
      product,
      baseUrl,
      signIn: ['password'],
      insecure: scheme === 'http' && !isPrivateHost(host),
      ...extra,
    };
  }

  private async probe(job: Job): Promise<void> {
    const replies: Reply[] = [];
    try {
      if (job.ask !== 'mediaBrowser') {
        const {match, reply} = await this.subsonicAt(job.base, job.order);
        if (match) {
          this.add(match);
          return;
        }
        if (reply.text.trim() === 'Disabled') {
          this.notes.push(
            'This is Ampache, but music apps are turned off in it. Turn on the Subsonic backend in its settings, then try again.',
          );
        }
        replies.push(reply);
      }
      if (job.ask !== 'subsonic') {
        const reply = await this.ask(`${job.base}/System/Info/Public`);
        const match = await this.mediaBrowserFrom(reply, job);
        if (match) {
          this.add(match);
          return;
        }
        replies.push(reply);
      }
    } catch (error) {
      if (!replies.length) {
        this.failed.push({
          base: job.base,
          kind: error instanceof NetError ? error.kind : 'network',
        });
        return;
      }
    }
    this.learn(job, replies);
  }

  private async mediaBrowserFrom(
    reply: Reply,
    job: Job,
  ): Promise<Match | null> {
    const info = readInfo(reply.text);
    if (!info) {
      return null;
    }
    const base = baseAfter(reply, job.base);
    const match = (kind: 'jellyfin' | 'emby', product: string): Match => ({
      order: job.order,
      openSubsonic: false,
      server: this.server(kind, product, base, {
        version: str(info.Version),
        serverId: str(info.Id),
      }),
    });
    if (info.ProductName === 'Jellyfin Server') {
      // Navidrome can answer just like Jellyfin, usually one folder down.
      const maybe = [
        ...(/^navidrome/i.test(info.ServerName) ? [base] : []),
        ...(/\/jellyfin$/i.test(base) ? [base.replace(/\/[^/]+$/, '')] : []),
      ];
      for (const at of maybe) {
        const real = await this.subsonicAt(at, job.order).catch(() => null);
        if (real?.match) {
          return real.match;
        }
      }
      return match('jellyfin', 'Jellyfin');
    }
    if (isEmby(info)) {
      return match('emby', 'Emby');
    }
    const other = str(info.ProductName);
    if (other && str(info.Version)) {
      this.notes.push(
        other === 'Ampache'
          ? 'This is Ampache, but music apps cannot use it yet. Turn on the Subsonic backend in its settings, then try again.'
          : `This is ${other.slice(0, 40)}, which Astra Afterglow cannot use.`,
      );
    }
    return null;
  }

  /** Something answered but it was not music: follow redirects, try folders. */
  private learn(job: Job, replies: Reply[]) {
    const here = split(job.base);
    if (
      here.scheme === 'http' &&
      replies.some((r) => r.status === 400 && /https|ssl/i.test(r.text))
    ) {
      this.wantsHttps.add(here.portNumber);
      return;
    }
    this.answered = true;
    if (!job.main) {
      return;
    }
    const extra: Job[] = [];
    let folders = job.next;
    replies.forEach((reply) => {
      const end = parseAddress(reply.url) ? split(reply.url) : here;
      const sameHost = bare(end.host) === bare(here.host);
      if (
        [401, 403, 407, 511].includes(reply.status) ||
        !sameHost ||
        LOGIN_PAGES.test(reply.url) ||
        LOGIN_PAGES.test(/<title>[^<]*/i.exec(reply.text)?.[0] ?? '')
      ) {
        this.login = true;
      }
      if (end.origin !== here.origin) {
        // Folders at the old address would only be sent on again.
        folders = [];
      }
      const base =
        end.origin +
        cleanPath(reply.url.replace(/^\w+:\/\/[^/?#]+/, '')).replace(
          PROBE_END,
          '',
        );
      if (!this.seen.has(base)) {
        this.seen.add(base);
        extra.push({
          base,
          order: job.order,
          ask: 'both',
          main: sameHost,
          next: sameHost
            ? job.next.map((one) => ({
                ...one,
                base: end.origin + split(one.base).path,
              }))
            : [],
        });
      }
    });
    folders.forEach((one) => {
      if (!this.seen.has(one.base)) {
        this.seen.add(one.base);
        extra.push({...one, order: job.order, main: false, next: []});
      }
    });
    this.queue.unshift(...extra);
  }

  private async found(): Promise<DetectResult> {
    const rank = {subsonic: 0, jellyfin: 1, emby: 2, local: 3};
    // One server often answers at several addresses.
    const same = new Set<string>();
    const unique = this.matches
      .sort(
        (a, b) =>
          rank[a.server.kind] - rank[b.server.kind] || a.order - b.order,
      )
      .filter(({server: {kind, product, version, serverId}}) => {
        const key = `${kind}|${serverId ?? `${product}|${version}`}`;
        const fresh = !same.has(key);
        same.add(key);
        return fresh;
      });
    await Promise.all(unique.map((match) => this.signInChoices(match)));
    return {ok: true, servers: unique.map(({server}) => server)};
  }

  private timeLeft(): number {
    return Math.max(500, Math.min(3000, this.deadline - Date.now()));
  }

  private async signInChoices({server, openSubsonic}: Match): Promise<void> {
    const options = {timeoutMs: this.timeLeft(), other: true};
    try {
      if (server.kind === 'jellyfin') {
        const reply = await send(
          `${server.baseUrl}/QuickConnect/Enabled`,
          options,
        );
        if (reply.status === 200 && reply.text.trim() === 'true') {
          server.signIn = ['quickConnect', 'password'];
        }
      } else if (server.product === 'LMS') {
        // LMS never accepts the account password from an app.
        server.signIn = ['apiKey'];
      } else if (server.product === 'Ampache') {
        server.signIn = ['password', 'apiKey'];
      } else if (openSubsonic) {
        const reply = await send(
          `${server.baseUrl}/rest/getOpenSubsonicExtensions.view?${query(API)}`,
          options,
        );
        const extensions = list(
          parseEnvelope(reply.text)?.body.openSubsonicExtensions,
        );
        if (extensions.some((one) => one.name === 'apiKeyAuthentication')) {
          server.signIn = ['password', 'apiKey'];
        }
      }
    } catch {
      // Password sign-in is always there.
    }
  }

  private async explain(): Promise<DetectResult> {
    const {host, port, scheme} = this.address;
    if (this.notes.length) {
      return {ok: false, reason: 'notMusic', message: this.notes[0]};
    }
    if (this.login) {
      return {
        ok: false,
        reason: 'loginPage',
        message:
          'A login page is in front of this server, and the app cannot get past it. Use an address that goes straight to the server, such as its address at home.',
      };
    }
    if (scheme === 'https' && needsHttp(host)) {
      return {
        ok: false,
        reason: 'tls',
        message:
          'Over Tailscale this app can only use http:// addresses. Tailscale still encrypts them. Type the address with http:// in front and the port of the server.',
      };
    }
    const https = await this.httpsTrouble();
    if (https) {
      return {ok: false, reason: 'tls', message: https};
    }
    if (this.answered) {
      return {
        ok: false,
        reason: 'notMusic',
        message: port
          ? 'Something answered, but it is not a music server this app knows. Check the number after the colon.'
          : 'Something answered, but it is not a music server this app knows. If your server uses its own port, add it to the end, like 192.168.1.20:4533.',
      };
    }
    return {
      ok: false,
      reason: 'unreachable',
      message: isTailscaleHost(host)
        ? 'Nothing answered at that address. It is a Tailscale address, so check that this TV is connected to Tailscale and that the server is on.'
        : this.atHome
        ? 'Nothing answered at that address. Check that it is typed right, that the server is on, and that this TV is on the same network.'
        : 'Nothing answered at that address. Check that it is typed right and that the server is on.',
    };
  }

  /**
   * Words for a certificate problem, or null. A TV may report a refused
   * certificate as a plain network failure, so also ask the same port over
   * http: a port that wants https says so.
   */
  private async httpsTrouble(): Promise<string | null> {
    const {host, port, scheme} = this.address;
    const typed = !!port || scheme === 'https';
    const certificate =
      'The server answered, but this TV does not trust its security certificate. Use an address with a public certificate, or at home its http:// address.';
    const suspects = this.failed
      .map(({base, kind}) => ({kind, ...split(base)}))
      .filter(
        (one) =>
          one.scheme === 'https' &&
          (one.kind === 'tls' || one.kind === 'network') &&
          // Routers and storage boxes at home have such a page of their own.
          (typed || !this.atHome || one.portNumber !== 443),
      );
    if (
      suspects.some(
        (one) => one.kind === 'tls' || this.wantsHttps.has(one.portNumber),
      )
    ) {
      return certificate;
    }
    // Without a typed https, plain http was already asked on every port but 443.
    const unasked = suspects.filter(
      (one) => scheme === 'https' || (one.portNumber === 443 && port !== 443),
    );
    for (const one of unasked.slice(0, 2)) {
      try {
        const reply = await send(`http://${host}:${one.portNumber}/`, {
          timeoutMs: limits.portMs,
          other: true,
        });
        if (reply.status === 400 && /https|ssl/i.test(reply.text)) {
          return certificate;
        }
        if (typed) {
          return 'The server answered, but not over https. Type the address with http:// in front instead.';
        }
      } catch (error) {
        // https failed at once, yet plain http is left waiting: the port is
        // open and expects https. With nothing there, both would fail alike.
        if (
          one.kind === 'network' &&
          error instanceof NetError &&
          error.kind === 'timeout'
        ) {
          return certificate;
        }
      }
    }
    return null;
  }
}

export const detect = async (typed: string): Promise<DetectResult> => {
  const address = parseAddress(typed);
  if (!address) {
    return {
      ok: false,
      reason: 'unreachable',
      message:
        'That does not look like an address. Try something like 192.168.1.20 or music.example.com.',
    };
  }
  return new Scan(address).run();
};
