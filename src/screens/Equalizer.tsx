import type {JSX} from 'react';
import {useApp} from '../app/context';
import type {Equal} from '../contracts';
import {BANDS, MOST_DB} from '../sound/rack';
import {EQUAL_PRESETS, equalOf, FLAT} from '../store/djSettings';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';

const short = (hz: number): string => (hz < 1000 ? String(hz) : `${hz / 1000}k`);
const OWN = 'My own';

/** Tone for the whole room. It stays on between songs. */
export function Equalizer(): JSX.Element {
  const app = useApp();
  const equal = equalOf(useStore(app.settings));
  const set = (patch: Partial<Equal>): void => app.settings.set({equal: {...equal, ...patch}});
  const preset = EQUAL_PRESETS.find((one) => one.preamp === equal.preamp && one.bands.every((db, i) => db === equal.bands[i]));
  const names = [...EQUAL_PRESETS.map((one) => one.name), ...(preset === undefined ? [OWN] : [])];
  return (
    <section>
      <h2>Equalizer</h2>
      <label className="check">
        <input type="checkbox" checked={equal.on} onChange={(e) => set({on: e.target.checked})} />
        On
      </label>
      <Choice
        label="Sounds like"
        value={preset?.name ?? OWN}
        from={Object.fromEntries(names.map((name) => [name, name]))}
        pick={(name) => {
          const to = EQUAL_PRESETS.find((one) => one.name === name);
          if (to !== undefined) set({on: true, bands: to.bands, preamp: to.preamp});
        }}
      />
      <div className="bands">
        {BANDS.map((hz, i) => (
          <label key={hz}>
            <input
              type="range"
              min={-MOST_DB}
              max={MOST_DB}
              step="1"
              value={equal.bands[i]}
              aria-label={`${hz} hertz`}
              aria-valuetext={`${equal.bands[i]} decibels`}
              onChange={(e) => set({on: true, bands: equal.bands.map((db, at) => (at === i ? Number(e.target.value) : db))})}
            />
            {short(hz)}
          </label>
        ))}
      </div>
      <label className="setting">
        Level before the bands
        <input type="range" min={-MOST_DB} max={MOST_DB} step="1" value={equal.preamp} onChange={(e) => set({preamp: Number(e.target.value)})} />
      </label>
      <button type="button" onClick={() => app.settings.set({equal: FLAT})}>
        Reset equalizer
      </button>
    </section>
  );
}
