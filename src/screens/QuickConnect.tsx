import {useEffect, useState, type JSX} from 'react';
import {useApp} from '../app/context';
import type {FoundServer, ServerProfile} from '../shared';
import {errorWords} from './useLoad';

/** Shows a code to approve in Jellyfin, and signs in once it is approved. */
export function QuickConnect(p: {
  server: FoundServer;
  done(profile: ServerProfile): Promise<void>;
  failed(message: string): void;
}): JSX.Element {
  const {servers} = useApp();
  const [on, setOn] = useState(false);
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!on) return;
    let live = true;
    let cancel = (): void => undefined;
    setCode('');
    p.failed('');
    const wait = async (): Promise<void> => {
      try {
        const quick = await servers.quickConnect(p.server);
        cancel = quick.cancel;
        if (live) {
          setCode(quick.code);
        } else {
          quick.cancel();
        }
        const profile = await quick.done;
        if (live) await p.done(profile);
      } catch (error) {
        if (!live) return;
        p.failed(errorWords(error));
        setOn(false);
      }
    };
    void wait();
    return () => {
      live = false;
      cancel();
    };
  }, [on, p.server]);

  if (!on) {
    return (
      <button type="button" onClick={() => setOn(true)}>
        Quick Connect
      </button>
    );
  }
  return (
    <div>
      {code === '' ? (
        <p>Getting a code…</p>
      ) : (
        <p role="status">
          In Jellyfin, open Quick Connect and type <strong>{code}</strong>
        </p>
      )}
      <button type="button" onClick={() => setOn(false)}>
        Cancel
      </button>
    </div>
  );
}
