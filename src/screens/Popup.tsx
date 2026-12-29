import {useEffect, useState, type JSX} from 'react';
import type {Ask, Now} from '../app/remote';
import type {Channel} from '../link/link';
import {clock} from './clock';
import {IconButton} from './IconButton';
import {useCoverSource} from './useCoverSource';

/** No answer in this time means that no player is open. */
export const ANSWER_MS = 400;
const ASK_MS = 500;
/** The song jumps once the slider rests, not on every step of a drag. */
const SETTLE_MS = 200;
/** By then the player has answered with the new position. */
const HOLD_MS = 900;

interface Props {
  channel: Channel;
  open(): void;
  close(): void;
  /** Opens a cover kept on this computer. */
  find(address: string): Promise<Blob>;
}

function Cover(p: {url: string; name: string; find: Props['find']}): JSX.Element {
  const [broken, setBroken] = useState('');
  const src = useCoverSource(p.url, p.find);
  if (src === '' || p.url === broken) {
    return (
      <span className="cover" aria-hidden="true">
        {p.name.trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  return <img className="cover" src={src} alt="" onError={() => setBroken(p.url)} />;
}

function Seek(p: {now: Now; seek(to: number): void}): JSX.Element {
  const {positionMs, durationMs} = p.now;
  const [wanted, setWanted] = useState<number | null>(null);
  useEffect(() => {
    if (wanted === null) return;
    const jump = setTimeout(() => p.seek(wanted), SETTLE_MS);
    const letGo = setTimeout(() => setWanted(null), HOLD_MS);
    return () => {
      clearTimeout(jump);
      clearTimeout(letGo);
    };
  }, [wanted]);
  const at = Math.min(wanted ?? positionMs, Math.max(1, durationMs));
  return (
    <div className="seek">
      <span>{clock(at)}</span>
      <input
        type="range"
        aria-label="Position in the song"
        aria-valuetext={`${clock(at)} of ${clock(durationMs)}`}
        min={0}
        max={Math.max(1, durationMs)}
        step={1000}
        disabled={durationMs <= 0}
        value={at}
        onChange={(e) => setWanted(Number(e.target.value))}
      />
      <span>{clock(durationMs)}</span>
    </div>
  );
}

export function Popup(p: Props): JSX.Element {
  const {channel} = p;
  const [now, setNow] = useState<Now | null>(null);
  const [waited, setWaited] = useState(false);
  const ask = (what: Ask): void => channel.postMessage(what);
  useEffect(() => {
    channel.onmessage = ({data}: MessageEvent<Now | Ask>) => {
      if ('title' in data) setNow(data);
    };
    const hello = (): void => channel.postMessage({ask: 'hello'} satisfies Ask);
    hello();
    const again = setInterval(hello, ASK_MS);
    const timer = setTimeout(() => setWaited(true), ANSWER_MS);
    return () => {
      clearInterval(again);
      clearTimeout(timer);
    };
  }, [channel]);
  const show = (): void => {
    if (now === null) p.open();
    else ask({ask: 'show'});
    p.close();
  };
  return (
    <main>
      {now !== null && now.title !== '' ? (
        <>
          <Cover url={now.cover} name={now.album} find={p.find} />
          <div className="words">
            <h1 title={now.title}>{now.title}</h1>
            <p title={now.artist}>{now.artist}</p>
          </div>
          <Seek key={now.title + now.durationMs} now={now} seek={(to) => ask({ask: 'seek', to})} />
          <div className="buttons">
            <IconButton name="Previous" act={() => ask({ask: 'previous'})} />
            <IconButton name={now.playing ? 'Pause' : 'Play'} act={() => ask({ask: 'playPause'})} />
            <IconButton name="Next" act={() => ask({ask: 'next'})} />
          </div>
          <label className="volume">
            Volume
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={now.volume}
              onChange={(e) => {
                const to = Number(e.target.value);
                setNow({...now, volume: to});
                ask({ask: 'volume', to});
              }}
            />
          </label>
        </>
      ) : (
        <>
          <h1>Astra Afterglow</h1>
          {now !== null && <p>Nothing is playing.</p>}
        </>
      )}
      <button type="button" className="show" disabled={now === null && !waited} onClick={show}>
        {now === null ? 'Open Astra Afterglow' : 'Show Astra Afterglow'}
      </button>
    </main>
  );
}
