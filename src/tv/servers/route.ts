/**
 * Tailscale servers are reached through a port on this TV. Profiles and
 * everything on screen keep the real address; it is swapped only here, at the
 * moment of use, because the tunnel may come up or change at any time.
 */
import * as tailnet from '@astra-music/tailnet';

/** For the server in use: requests, songs and pictures. */
export const route = (url: string): string => tailnet.route(url);

/**
 * For a server that is not in use yet: finding it and signing in. The tunnel
 * takes these one at a time, so any timeout must start inside `run`.
 */
export const routeOther = <T>(
  url: string,
  run: (url: string, headers: Record<string, string>) => Promise<T>,
): Promise<T> =>
  tailnet.withTarget(url, (at) =>
    // The port closes straight after, so a kept-open connection is no use.
    run(at, at === url ? {} : {Connection: 'close'}),
  );

/** The real address of a reply that came through the tunnel. */
export const unroute = (shown: string, asked: string): string => {
  const origin = /^https?:\/\/[^/?#]+/i;
  return tailnet.isLocal(shown)
    ? shown.replace(origin, () => origin.exec(asked)?.[0] ?? '')
    : shown;
};

/** This https address belongs to a tailnet, and only http can go through the tunnel. */
export const needsHttp = (host: string): boolean =>
  tailnet.isRouted(`http://${host}/`);
