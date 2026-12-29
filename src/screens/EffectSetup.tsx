import type {JSX} from 'react';
import {useApp} from '../app/context';
import {LINK_FROM, LINKS, linksOf} from '../app/reactions';
import type {LinkFrom} from '../contracts';
import {EFFECTS, type Effect} from '../sound/rack';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';

export const EFFECT_NAMES: Record<Effect, string> = {
  bass: 'Bass cut', echo: 'Echo', sweep: 'Sweep', build: 'Build up', space: 'Big room', flanger: 'Jet', phaser: 'Swirl',
};
const ECHOES: Array<[number, string]> = [[0.25, '¼ beat'], [0.5, '½ beat'], [0.75, '¾ beat'], [1, '1 beat'], [2, '2 beats']];

/** How strong the effects are, and what the visuals do with them. */
export function EffectSetup(): JSX.Element {
  const app = useApp();
  const s = useStore(app.settings);
  const links = linksOf(s.links);
  return (
    <>
      <details>
        <summary>How strong the effects are</summary>
        {EFFECTS.map((one) => (
          <label key={one} className="setting">
            {EFFECT_NAMES[one]}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.amounts[one] ?? 0.5}
              onChange={(e) => app.settings.set({amounts: {...s.amounts, [one]: Number(e.target.value)}})}
            />
          </label>
        ))}
        <label className="setting">
          Time between echoes
          <select value={s.echoBeats} onChange={(e) => app.settings.set({echoBeats: Number(e.target.value)})}>
            {ECHOES.map(([beats, name]) => (
              <option key={beats} value={beats}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => app.settings.set({amounts: {}, echoBeats: 0.75})}>
          As it was
        </button>
      </details>
      <details>
        <summary>What the visuals do</summary>
        {(Object.keys(LINK_FROM) as LinkFrom[]).map((from) => (
          <Choice key={from} label={LINK_FROM[from]} value={links[from]} from={LINKS} pick={(to) => app.settings.set({links: {...links, [from]: to}})} />
        ))}
      </details>
    </>
  );
}
