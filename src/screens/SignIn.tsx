import {useEffect, useRef, useState, type FormEvent, type JSX} from 'react';
import {useApp} from '../app/context';
import {originsFor} from '../servers/access';
import {plainWords} from '../servers/words';
import type {Credentials, FoundServer, ServerProfile} from '../shared';
import {QuickConnect} from './QuickConnect';
import {errorWords} from './useLoad';

const NO_ACCESS = 'Astra Afterglow needs your permission to reach that address.';

export function SignIn(): JSX.Element {
  const app = useApp();
  const [address, setAddress] = useState('');
  const [found, setFound] = useState<FoundServer[]>([]);
  const [server, setServer] = useState<FoundServer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** One thing at a time, with its failure in plain words. */
  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      if (live.current) setError(errorWords(e));
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const connect = (e: FormEvent): void => {
    e.preventDefault();
    if (originsFor(address).length === 0) {
      setError('Type the address of your music server.');
      return;
    }
    // Asked before anything is awaited, or the browser refuses to ask.
    const asked = app.access.request(address);
    void run(async () => {
      const allowed = await asked.catch(() => false);
      if (!allowed) {
        setError(NO_ACCESS);
        return;
      }
      const result = await app.servers.detect(address.trim());
      if (!live.current) return;
      if (!result.ok) {
        setError(plainWords(result.message));
        return;
      }
      setFound(result.servers);
      setServer(result.servers.length === 1 ? result.servers[0] : null);
    });
  };

  const startOver = (): void => {
    setFound([]);
    setServer(null);
    setError('');
  };

  return (
    <main className="sign-in">
      <h1>Astra Afterglow</h1>
      {found.length === 0 && (
        <form onSubmit={connect}>
          <label>
            Server address
            <input
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>
          <button type="submit" disabled={busy}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </form>
      )}
      {found.length === 0 && app.local !== null && (
        <section>
          <p className="detail">No music server? Play the music that is on this computer.</p>
          <button type="button" disabled={busy} onClick={() => void run(app.useLocal)}>
            Use music on this computer
          </button>
        </section>
      )}
      {found.length > 0 && server === null && (
        <section>
          <h2>Which one?</h2>
          <ul>
            {found.map((one) => (
              <li key={`${one.kind} ${one.baseUrl}`}>
                <button type="button" onClick={() => setServer(one)}>
                  {one.product}
                </button>
                <span className="detail">{one.baseUrl}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {server !== null && (
        <Login
          server={server}
          busy={busy}
          signIn={(creds) => run(async () => app.signedIn(await app.servers.signIn(server, creds)))}
          signedIn={(profile) => run(() => app.signedIn(profile))}
          failed={setError}
        />
      )}
      {error !== '' && <p role="alert">{error}</p>}
      {found.length > 0 && (
        <button type="button" disabled={busy} onClick={startOver}>
          Use another address
        </button>
      )}
    </main>
  );
}

function Login(p: {
  server: FoundServer;
  busy: boolean;
  signIn(creds: Credentials): Promise<void>;
  signedIn(profile: ServerProfile): Promise<void>;
  failed(message: string): void;
}): JSX.Element {
  const {server} = p;
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [key, setKey] = useState('');
  return (
    <section>
      <h2>{server.product}</h2>
      {server.insecure && (
        <p className="warning">This address is not encrypted. Someone on the way could read your password.</p>
      )}
      {server.signIn.includes('quickConnect') && (
        <QuickConnect server={server} done={p.signedIn} failed={p.failed} />
      )}
      {server.signIn.includes('password') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void p.signIn({type: 'password', userName, password});
          }}
        >
          <label>
            User name
            <input autoComplete="username" value={userName} onChange={(e) => setUserName(e.target.value)} />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button type="submit" disabled={p.busy}>
            Sign in
          </button>
        </form>
      )}
      {server.signIn.includes('apiKey') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void p.signIn({type: 'apiKey', key});
          }}
        >
          <label>
            API key
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          </label>
          <button type="submit" disabled={p.busy}>
            Sign in with key
          </button>
        </form>
      )}
    </section>
  );
}
