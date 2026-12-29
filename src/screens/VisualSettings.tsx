import type {JSX} from 'react';
import {useApp} from '../app/context';
import {rotationOf} from '../app/rotation';
import {VISUALS} from '../contracts';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';
import {Looks} from './VisualExtras';

const CHANGE = {never: 'Never', song: 'Every song', minutes: 'Every few minutes'};
const FEEL = {calm: 'Calm', normal: 'Normal', wild: 'Wild'};

/** Which visuals take turns, and how each of them looks. */
export function VisualSettings(): JSX.Element {
  const app = useApp();
  const s = useStore(app.settings);
  const rotation = rotationOf(s);
  const turn = (id: (typeof rotation)[number], on: boolean): void =>
    app.settings.set({rotation: on ? [...rotation, id] : rotation.filter((one) => one !== id)});
  return (
    <>
      <section>
        <h2>Visuals in the rotation</h2>
        <p className="detail">Only ticked visuals take turns. Show puts any visual up now.</p>
        <ul className="rotation">
          {VISUALS.map((one) => {
            const on = rotation.includes(one.id);
            return (
              <li key={one.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={on && rotation.length === 1}
                    onChange={(e) => turn(one.id, e.target.checked)}
                  />
                  {one.name}
                </label>
                <button
                  type="button"
                  aria-label={`Show ${one.name}`}
                  aria-pressed={one.id === s.visual}
                  onClick={() => app.settings.set({visual: one.id, lookId: ''})}
                >
                  Show
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="tuning">
        <Looks />
      </section>
      <section>
        <h2>Changing by itself</h2>
        <Choice
          label="Change visual"
          value={s.changeVisual}
          from={CHANGE}
          pick={(changeVisual) => app.settings.set({changeVisual})}
        />
        <Choice label="Feel" value={s.feel} from={FEEL} pick={(feel) => app.settings.set({feel})} />
      </section>
    </>
  );
}
