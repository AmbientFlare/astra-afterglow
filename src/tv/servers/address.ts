export interface Address {
  /** Only when the person typed one. */
  scheme?: 'http' | 'https';
  /** IPv6 keeps its square brackets. */
  host: string;
  port?: number;
  /** '' or '/something', no slash at the end. */
  path: string;
}

/** Pages people copy from a browser, which are not part of the server's address. */
const PAGE =
  /\/((web|app|rest|login)(\/.*)?|index\.\w+|login\.\w+|system\/info(\/.*)?)$/i;

export const cleanPath = (path: string): string =>
  path
    .split(/[?#]/, 1)[0]
    .replace(/\/{2,}/g, '/')
    .replace(PAGE, '')
    .replace(/\/+$/, '');

/** Null when it cannot be an address at all. */
export const parseAddress = (typed: string): Address | null => {
  let rest = typed.replace(/\s+/g, '');
  let scheme: Address['scheme'];
  const lead = /^(https?):\/+/i.exec(rest);
  if (lead) {
    scheme = lead[1].toLowerCase() as Address['scheme'];
    rest = rest.slice(lead[0].length);
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rest)) {
    return null;
  }
  const end = rest.search(/[/?#]/);
  const tail = end < 0 ? '' : rest.slice(end);
  let place = end < 0 ? rest : rest.slice(0, end);
  place = place.slice(place.lastIndexOf('@') + 1).toLowerCase();

  let host: string;
  let port: number | undefined;
  if (/^[0-9a-f]*:[0-9a-f:.]*:[0-9a-f:.]*$/.test(place)) {
    host = `[${place}]`;
  } else {
    const split = /^(\[[0-9a-f:.]+\]|[^:[\]]+)(?::(\d*))?$/.exec(place);
    if (!split) {
      return null;
    }
    host = split[1].replace(/\.$/, '');
    if (split[2]) {
      port = Number(split[2]);
      if (port < 1 || port > 65535) {
        return null;
      }
    }
  }
  if (!host || !/^(\[.+\]|[^\s"'<>\\^`{|}%,;!()=+&*$]+)$/.test(host)) {
    return null;
  }
  return {scheme, host, port, path: cleanPath(tail)};
};

const ipv4 = (host: string): number[] | null =>
  /^\d+(\.\d+){3}$/.test(host) ? host.split('.').map(Number) : null;

export const isTailscaleHost = (host: string): boolean => {
  const ip = ipv4(host);
  return ip
    ? ip[0] === 100 && ip[1] >= 64 && ip[1] <= 127
    : /\.ts\.net$/.test(host) || /^\[fd7a:115c:a1e0:/.test(host);
};

/** At home or inside an encrypted tunnel: nothing crosses the internet in the clear. */
export const isPrivateHost = (host: string): boolean => {
  if (isTailscaleHost(host)) {
    return true;
  }
  if (host[0] === '[') {
    return /^\[(::1\]|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/.test(host);
  }
  const ip = ipv4(host);
  if (ip) {
    const [a, b] = ip;
    return (
      a === 10 ||
      a === 127 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254)
    );
  }
  return (
    !host.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(host)
  );
};

export const originOf = (
  scheme: string,
  host: string,
  port?: number,
): string => {
  const usual = scheme === 'https' ? 443 : 80;
  return `${scheme}://${host}${port && port !== usual ? `:${port}` : ''}`;
};
