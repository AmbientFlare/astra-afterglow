import {useState, type JSX} from 'react';
import {useApp} from '../app/context';
import {PLAIN_KNOBS} from '../app/control';
import {VISUALS, type Knobs} from '../contracts';
import {useStore} from '../store/useStore';
import {HAS_KNOBS} from '../visuals/painter';

const SLIDERS = [
  ['Liquid', 'Still', 'Dripping'],
  ['Effects', 'Clean', 'Weird'],
  ['Color', 'Real', 'Unreal'],
  ['Speed', 'Slow', 'Fast'],
] as const;

/** Every visual keeps its own sliders. A set worth keeping can be saved under a name. */
export function Looks(): JSX.Element {
  const app = useApp();
  const {visual, looks, lookId, tweaks} = useStore(app.settings);
  const [name, setName] = useState('');
  const look = looks.find((one) => one.id === lookId);
  const knobs = look?.knobs ?? tweaks[visual] ?? PLAIN_KNOBS;

  const change = (next: Knobs): void => {
    if (look === undefined) app.settings.set({tweaks: {...tweaks, [visual]: next}});
    else app.settings.set({looks: looks.map((one) => (one.id === look.id ? {...one, knobs: next} : one))});
  };
  const save = (): void => {
    const made = {id: crypto.randomUUID(), name: name.trim() || `My look ${looks.length + 1}`, base: visual, knobs};
    app.settings.set({looks: [...looks, made], lookId: made.id});
    setName('');
  };
  const remove = (id: string): void => {
    app.settings.set({looks: looks.filter((one) => one.id !== id), lookId: lookId === id ? '' : lookId});
  };

  return (
    <>
      <h2>Fine tuning: {look?.name ?? VISUALS.find((one) => one.id === visual)?.name}</h2>
      {SLIDERS.map(
        ([name, low, high], i) =>
          (i > 0 || HAS_KNOBS.includes(visual)) && (
            <label key={name} className="look-knob">
              <span>{name}</span>
              <span className="detail">{low}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={knobs[i]}
                onChange={(e) => change(knobs.map((k, at) => (at === i ? Number(e.target.value) : k)) as Knobs)}
              />
              <span className="detail">{high}</span>
            </label>
          ),
      )}
      <div className="actions">
        <button type="button" onClick={() => change([Math.random(), Math.random(), Math.random(), Math.random()])}>
          Surprise me
        </button>
        <button type="button" onClick={() => change(PLAIN_KNOBS)}>
          Back to normal
        </button>
      </div>
      <form
        className="actions"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input aria-label="Name for this look" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Save this look</button>
      </form>
      {looks.length > 0 && <h2>My looks</h2>}
      {looks.map((one) => (
        <div key={one.id} className="own-row">
          <button
            type="button"
            aria-pressed={one.id === lookId}
            onClick={() => app.settings.set({visual: one.base, lookId: one.id})}
          >
            {one.name}
          </button>
          <button type="button" aria-label={`Remove ${one.name}`} onClick={() => remove(one.id)}>
            Remove
          </button>
        </div>
      ))}
    </>
  );
}
