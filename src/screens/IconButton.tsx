import type {JSX} from 'react';

const SHAPES = {
  Previous: 'M6 5h2v14H6zM20 5v14L9 12z',
  Play: 'M7 4v16l13-8z',
  Pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  Next: 'M16 5h2v14h-2zM4 5v14l11-7z',
};

export function IconButton(p: {name: keyof typeof SHAPES; act(): void}): JSX.Element {
  return (
    <button type="button" className={`icon ${p.name.toLowerCase()}`} aria-label={p.name} title={p.name} onClick={p.act}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={SHAPES[p.name]} />
      </svg>
    </button>
  );
}
