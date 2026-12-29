/**
 * Browser permission patterns have no port, so a typed address becomes origin
 * patterns with the host only; when no scheme was typed, both are asked for.
 * Nonsense asks for nothing.
 */
export function originsFor(address: string): string[] {
  const a = address.trim();
  if (a === '') {
    return [];
  }
  const explicit = /^https?:\/\//i.test(a);
  let url: URL;
  try {
    url = new URL(explicit ? a : `http://${a}`);
  } catch {
    return [];
  }
  const host = url.hostname;
  if (host === '') {
    return [];
  }
  return explicit ? [`${url.protocol}//${host}/*`] : [`http://${host}/*`, `https://${host}/*`];
}

export interface Access {
  request(address: string): Promise<boolean>;
  /** After signing out the address is no longer needed. */
  giveBack?(address: string): Promise<void>;
}

/** Asks the browser for access to the typed address, and only that. */
export const browserAccess: Access = {
  request(address: string): Promise<boolean> {
    const origins = originsFor(address);
    if (origins.length === 0) {
      return Promise.resolve(false);
    }
    return chrome.permissions.request({origins});
  },
  async giveBack(address: string): Promise<void> {
    await chrome.permissions.remove({origins: originsFor(address)}).catch(() => undefined);
  },
};