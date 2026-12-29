import {useRef, useState, type JSX} from 'react';
import {useApp} from '../app/context';
import type {Desk} from '../app/desk';
import type {DeckNow} from '../sound/webEngine';
import {inStep} from '../sound/deckMath';
import type {Marks} from '../store/songMarks';

const SLOWEST = 40;
const FASTEST = 240;

/** For songs whose beat was counted wrong. It is remembered with the song. */
export function DeckBeat({desk, now}: {desk: Desk; now: DeckNow}): JSX.Element {
  const app = useApp();
  const {beat} = now;
  const marks = desk.marks.get(now.url);
  const bpm = beat && 60_000 / beat.everyMs;
  const [typed, setTyped] = useState('');
  const taps = useRef<number[]>([]);
  const save = (patch: Partial<Marks>): void => {
    desk.marks.set(now.url, patch).catch(() => app.notify('This could not be saved.'));
  };
  const count = (to: number): void => {
    if (to >= SLOWEST && to <= FASTEST) save({bpm: Math.round(to * 100) / 100});
    else app.notify(`Beats per minute go from ${SLOWEST} to ${FASTEST}.`);
  };
  const tap = (): void => {
    const at = performance.now();
    const last = taps.current.at(-1);
    taps.current = last !== undefined && at - last > 2000 ? [at] : [...taps.current.slice(-15), at];
    const {length} = taps.current;
    if (length >= 4) count((60_000 * (length - 1)) / (at - taps.current[0]) / now.rate);
  };
  const beatHere = (): void => {
    if (beat === null) return;
    const {positionMs} = desk.decks().find((one) => one.key === now.key) ?? now;
    // The beat that is nearest moves here.
    const nearest = inStep(beat.atMs, beat, positionMs, beat, 4);
    save({shiftMs: (marks.shiftMs ?? 0) + positionMs - nearest});
  };
  return (
    <div className="beat-tools">
      <p className="detail">Is the beat counted wrong? Set it here. It is remembered for this song.</p>
      <div className="actions">
        <label>
          BPM{' '}
          <input
            type="number"
            min={SLOWEST}
            max={FASTEST}
            step={0.1}
            value={typed === '' ? (bpm?.toFixed(1) ?? '') : typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => {
              if (typed !== '') count(Number(typed));
              setTyped('');
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        <button type="button" onClick={tap}>
          Tap the beat
        </button>
        <button type="button" disabled={bpm === null} onClick={() => bpm && count(bpm / 2)}>
          Half
        </button>
        <button type="button" disabled={bpm === null} onClick={() => bpm && count(bpm * 2)}>
          Double
        </button>
      </div>
      <div className="actions">
        <button type="button" disabled={beat === null} onClick={beatHere}>
          First beat is now
        </button>
        <button type="button" disabled={beat === null} onClick={() => save({shiftMs: (marks.shiftMs ?? 0) - 10})}>
          Beats earlier
        </button>
        <button type="button" disabled={beat === null} onClick={() => save({shiftMs: (marks.shiftMs ?? 0) + 10})}>
          Beats later
        </button>
        <button type="button" onClick={() => save({bpm: undefined, shiftMs: undefined})}>
          As it was
        </button>
      </div>
    </div>
  );
}
