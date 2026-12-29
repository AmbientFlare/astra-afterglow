import {allowMissing} from '../core/optionalFetch';
import {ServerError} from '../core/types';
import {route, routeOther, unroute} from './route';

export type Raw = Record<string, any>;
export type Params = Record<
  string,
  string | number | boolean | string[] | undefined
>;

export interface Reply {
  status: number;
  /** Address after redirects. */
  url: string;
  text: string;
  retryAfterMs?: number;
}

/** Never carries the address: Subsonic addresses contain the sign-in. */
export class NetError extends Error {
  constructor(public kind: 'timeout' | 'network' | 'tls' | 'aborted') {
    super('Network request failed');
  }
}

export interface SendOptions {
  optional?: boolean;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** The server is not the one in use: finding it, signing in or out. */
  other?: boolean;
}

/** Joined by hand: React Native's own URL class mishandles ports and slashes. */
export const query = (params: Params): string => {
  const parts: string[] = [];
  Object.keys(params).forEach((key) => {
    const value = params[key];
    if (value === undefined) {
      return;
    }
    (Array.isArray(value) ? value : [value]).forEach((one) =>
      parts.push(
        `${encodeURIComponent(key)}=${encodeURIComponent(String(one))}`,
      ),
    );
  });
  return parts.join('&');
};

const describe = (error: any): string =>
  [error?.message, error?.code, error?.cause?.code, error?.cause?.message]
    .filter(Boolean)
    .join(' ');

const netKind = (error: unknown): 'network' | 'tls' => {
  const text = describe(error);
  // This one means the port speaks plain http, not that a certificate is bad.
  if (/wrong.version.number|packet.length/i.test(text)) {
    return 'network';
  }
  return /cert|ssl|tls|self.signed|unable to verify/i.test(text)
    ? 'tls'
    : 'network';
};

export const send = async (
  url: string,
  {other, ...options}: SendOptions = {},
): Promise<Reply> => {
  const reply = await (other
    ? routeOther(url, (at, headers) =>
        sendTo(at, {...options, headers: {...options.headers, ...headers}}),
      )
    : sendTo(route(url), options));
  return {...reply, url: unroute(reply.url, url)};
};

const sendTo = async (
  url: string,
  {timeoutMs = 20000, signal, optional, ...init}: SendOptions,
): Promise<Reply> => {
  if (signal?.aborted) {
    throw new NetError('aborted');
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: () => void = () => undefined;
  // Raced rather than only aborted, so a runtime that ignores the abort while
  // reading the body still cannot hang a screen.
  const stopped = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(new NetError('aborted'));
      controller.abort();
    };
    timer = setTimeout(() => {
      reject(new NetError('timeout'));
      controller.abort();
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort);
  });
  const work = async (): Promise<Reply> => {
    const requestInit: RequestInit = {
      ...init,
      credentials: 'omit',
      signal: controller.signal,
    };
    if (optional) {
      allowMissing.add(requestInit);
    }
    const response = await fetch(url, requestInit);
    const text = await response.text();
    const wait = Number(response.headers.get('retry-after'));
    return {
      status: response.status,
      url: response.url || url,
      text,
      retryAfterMs: wait > 0 ? wait * 1000 : undefined,
    };
  };
  try {
    return await Promise.race([work(), stopped]);
  } catch (error) {
    throw error instanceof NetError ? error : new NetError(netKind(error));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
};

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(() => resolve(), ms));

const MAX_BUSY_WAIT_MS = 5000;

/**
 * send() for a signed-in client: reads get one more try after a network
 * failure or a "busy" answer; anything that changes the server gets none.
 */
export const request = async (
  url: string,
  options: SendOptions & {read: boolean},
): Promise<Reply> => {
  const {read, ...rest} = options;
  const attempt = async () => {
    try {
      return await send(url, rest);
    } catch (error) {
      return error as NetError;
    }
  };
  let result = await attempt();
  if (read) {
    if (result instanceof NetError && result.kind !== 'tls') {
      result = await attempt();
    } else if (!(result instanceof NetError) && result.status === 429) {
      await sleep(Math.min(result.retryAfterMs ?? 1000, MAX_BUSY_WAIT_MS));
      result = await attempt();
    }
  }
  if (result instanceof NetError) {
    throw new ServerError(
      'unreachable',
      result.kind === 'tls'
        ? "This TV does not trust your server's security certificate, so it could not connect."
        : result.kind === 'timeout'
        ? 'Your music server took too long to answer. Check that it is on, then try again.'
        : 'Could not reach your music server. Check that it is on and that this TV is online.',
    );
  }
  return result;
};

/** The error for a reply that failed without saying anything more useful. */
export const statusError = (status: number): ServerError => {
  if (status === 401) {
    return new ServerError(
      'auth',
      'Your server signed this TV out. Sign in again.',
    );
  }
  if (status === 403) {
    return new ServerError(
      'unsupported',
      'Your account is not allowed to do that on this server.',
    );
  }
  if (status === 404) {
    return new ServerError(
      'notFound',
      'That is not on your music server any more.',
    );
  }
  if (status === 405 || status === 410 || status === 501) {
    return new ServerError(
      'unsupported',
      'Your music server does not offer that.',
    );
  }
  if (status === 429) {
    return new ServerError(
      'server',
      'Your music server is busy. Wait a minute, then try again.',
    );
  }
  return new ServerError(
    'server',
    'Your music server had a problem. Try again in a moment.',
  );
};

export const strangeReply = () =>
  new ServerError(
    'server',
    'Your music server sent something unexpected. There may be a login page in front of it.',
  );
