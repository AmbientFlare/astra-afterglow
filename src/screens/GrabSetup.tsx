import {useState, type JSX} from 'react';
import type {Dj} from '../app/app';
import {useApp} from '../app/context';
import type {Grab, GrabBox, How} from '../sound/grabBox';
import {PAD_COLORS} from '../store/djSettings';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';

export const GRAB_BEATS = [1, 2, 4, 8, 16, 32];
const HOW: Record<How, string> = {over: 'On top of the song', swap: 'Instead of the song', fade: 'Instead of the song, with a fade'};

/** How much the Grab button takes. */
export function GrabLength(): JSX.Element {
  const app = useApp();
  const {grabBeats} = useStore(app.settings);
  return (
    <label className="setting">
      Beats to grab
      <select value={grabBeats} onChange={(e) => app.settings.set({grabBeats: Number(e.target.value)})}>
        {GRAB_BEATS.map((n) => (
          <option key={n} value={n}>{n >= 4 ? `${n} (${n / 4} ${n === 4 ? 'bar' : 'bars'})` : n}</option>
        ))}
      </select>
    </label>
  );
}

/** Changes one grab at a time. */
export function GrabSetup({dj}: {dj: Dj}): JSX.Element | null {
  return dj.grabs === undefined ? null : <Setup box={dj.grabs} />;
}
function Setup({box}: {box: GrabBox}): JSX.Element | null {
  const app = useApp();
  const have = useStore(box.list).grabs.filter((one): one is Grab => one !== null);
  const [at, setAt] = useState(0);
  const grab = have.find((one) => one.slot === at) ?? have[0];
  if (grab === undefined) return null;
  const change = (patch: Parameters<GrabBox['change']>[1]): void => void box.change(grab.slot, patch).catch(() => app.notify('This change could not be saved.'));
  return (
    <details>
      <summary>Change the grabs</summary>
      <Choice label="Grab" value={String(grab.slot)} from={Object.fromEntries(have.map((one) => [String(one.slot), `${one.slot + 1}: ${one.name}`]))} pick={(to) => setAt(Number(to))} />
      <Choice label="Comes in" value={grab.how} from={HOW} pick={(how) => change({how})} />
      <label className="setting">
        Name
        <input value={grab.name} maxLength={24} onChange={(e) => change({name: e.target.value})} />
      </label>
      <div className="actions" role="group" aria-label="Color of the grab">
        {PAD_COLORS.map((color, i) => (
          <button key={color} type="button" className="swatch" style={{background: color}} aria-label={`Color ${i + 1}`} aria-pressed={grab.color === color} onClick={() => change({color})} />
        ))}
      </div>
      <label className="setting">
        Volume
        <input type="range" min="0" max="1" step="0.05" value={grab.volume} onChange={(e) => change({volume: Number(e.target.value)})} />
      </label>
      <div className="actions">
        <button type="button" onClick={() => void box.remove(grab.slot).catch(() => app.notify('This grab could not be deleted.'))}>
          Delete this grab
        </button>
      </div>
    </details>
  );
}
