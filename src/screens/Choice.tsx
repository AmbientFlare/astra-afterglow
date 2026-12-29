import type {JSX} from 'react';

/** A named list to pick one thing from. */
export function Choice<T extends string>(p: {
  label: string;
  value: T;
  from: Record<T, string>;
  pick(value: T): void;
}): JSX.Element {
  return (
    <label className="setting">
      {p.label}
      <select value={p.value} onChange={(e) => p.pick(e.target.value as T)}>
        {(Object.keys(p.from) as T[]).map((id) => (
          <option key={id} value={id}>
            {p.from[id]}
          </option>
        ))}
      </select>
    </label>
  );
}
