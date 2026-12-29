import {useEffect, useRef, useState, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import type {PlayerPhase} from '../shared';
import {useStore} from '../store/useStore';
import {IconButton} from './IconButton';
import {clock} from './clock';

/** Music is on, or trying to be: the button offers Pause. */
export const isOn = (phase: PlayerPhase): boolean =>
  phase === 'playing' || phase === 'loading' || phase === 'reconnecting';

export function SongButtons(): JSX.Element {
  const {player} = useApp();
  const {phase} = usePlayer();
  return (
    <div className="song-buttons">
      <IconButton name="Previous" act={() => player.previous()} />
      <IconButton name={isOn(phase) ? 'Pause' : 'Play'} act={() => player.toggle()} />
      <IconButton name="Next" act={() => player.next()} />
    </div>
  );
}

const TICK_MS = 250;

/** The position, a few times a second. */
export function usePosition(): {positionMs: number; durationMs: number} {
  const {player} = useApp();
  const [at, setAt] = useState(() => player.position());
  useEffect(() => {
    const tick = (): void => setAt(player.position());
    tick();
    const timer = setInterval(tick, TICK_MS);
    const off = player.subscribe(tick);
    return () => {
      clearInterval(timer);
      off();
    };
  }, [player]);
  return at;
}

/** A slider keeps the arrow keys while it has the focus, so it lets go after the mouse. */
const letGo = (e: {currentTarget: HTMLElement}): void => e.currentTarget.blur();

/** The song jumps once the slider rests, not on every step of a drag. */
const SETTLE_MS = 200;

export function SeekBar(): JSX.Element {
  const {player} = useApp();
  const {positionMs, durationMs} = usePosition();
  const [wanted, setWanted] = useState<number | null>(null);
  useEffect(() => {
    if (wanted === null) return;
    const timer = setTimeout(() => {
      player.seek(wanted);
      setWanted(null);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [player, wanted]);
  const at = wanted ?? positionMs;
  return (
    <div className="seek">
      <span className="time">{clock(at)}</span>
      <input
        type="range"
        aria-label="Position in the song"
        aria-valuetext={`${clock(at)} of ${clock(durationMs)}`}
        min={0}
        max={Math.max(1, durationMs)}
        step={1000}
        disabled={durationMs <= 0}
        value={Math.min(at, Math.max(1, durationMs))}
        onChange={(e) => setWanted(Number(e.target.value))}
        onPointerUp={letGo}
      />
      <span className="time">{clock(durationMs)}</span>
    </div>
  );
}

const WHEEL_STEP = 0.05;

export function Volume(): JSX.Element {
  const {settings} = useApp();
  const {volume} = useStore(settings);
  const box = useRef<HTMLLabelElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el === null) return;
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      const next = settings.get().volume + (e.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP);
      settings.set({volume: Math.round(Math.min(1, Math.max(0, next)) * 100) / 100});
    };
    // React's own wheel events cannot stop the page from scrolling.
    el.addEventListener('wheel', wheel, {passive: false});
    return () => el.removeEventListener('wheel', wheel);
  }, [settings]);
  return (
    <label className="volume" ref={box}>
      Volume
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(e) => settings.set({volume: Number(e.target.value)})}
        onPointerUp={letGo}
      />
    </label>
  );
}
