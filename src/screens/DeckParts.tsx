import {createContext, useContext, type JSX, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import type {Control} from '../app/controls';

/** What the buttons of the decks act on, and which one a DJ deck is about to learn. */
export interface Parts {
  controls: Record<string, Control>;
  learning: boolean;
  wants: string;
  want(id: string): void;
}
export const PartsContext = createContext<Parts>({controls: {}, learning: false, wants: '', want: () => undefined});

function usePart(id: string): {one: Control; learning: boolean; mark: string; want(): void} {
  const {controls, learning, wants, want} = useContext(PartsContext);
  return {one: controls[id], learning, mark: learning ? (wants === id ? ' part-wanted' : ' part-learn') : '', want: () => want(id)};
}

/** A button of a deck. It acts when it goes down, not when it is let go: half a beat is a lot here. */
export function Press(p: {id: string; name?: string; className?: string; title?: string; off?: boolean; color?: string; children: ReactNode}): JSX.Element {
  const {one, learning, mark, want} = usePart(p.id);
  return (
    <button
      type="button"
      className={`${p.className ?? ''}${mark}`}
      aria-label={p.name}
      title={p.title}
      disabled={p.off && !learning}
      aria-pressed={one.lit?.()}
      style={p.color === undefined ? undefined : {background: p.color, color: '#111'}}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (learning) return want();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        one.down?.();
      }}
      onPointerUp={() => !learning && one.up?.()}
      onPointerCancel={() => !learning && one.up?.()}
      onClick={(e) => {
        // From the keyboard. The mouse was here already.
        if (e.detail !== 0) return;
        if (learning) return want();
        one.down?.();
        one.up?.();
      }}
    >
      {p.children}
    </button>
  );
}

export function Slide(p: {id: string; name: string; className?: string; plain?: number; off?: boolean}): JSX.Element {
  const {one, learning, mark, want} = usePart(p.id);
  return (
    <input
      type="range"
      className={`${p.className ?? ''}${mark}`}
      aria-label={p.name}
      min={0}
      max={1}
      step={0.005}
      value={one.at?.() ?? 0}
      disabled={p.off && !learning}
      onPointerDown={(e) => {
        if (!learning) return;
        e.preventDefault();
        want();
      }}
      onChange={(e) => !learning && one.to?.(Number(e.target.value))}
      onDoubleClick={() => p.plain !== undefined && !learning && one.to?.(p.plain)}
    />
  );
}

/** This many pixels turn a knob all the way. */
const DIAL_PX = 150;

/** A round knob: pull it up or down. A double click puts it back. */
export function Dial(p: {id: string; name: string; plain: number; label?: ReactNode}): JSX.Element {
  const {one, learning, mark, want} = usePart(p.id);
  const at = one.at?.() ?? 0;
  const to = (value: number): void => one.to?.(Math.min(1, Math.max(0, value)));
  const move = (e: PointerEvent): void => {
    if (e.buttons === 1 && !learning) to(at + (e.movementX - e.movementY) / DIAL_PX);
  };
  const press = (e: KeyboardEvent): void => {
    const by = {ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02}[e.key];
    if (by === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    to(at + by);
  };
  return (
    <div className="dial-box">
      <div
        className={`dial${mark}`}
        role="slider"
        tabIndex={0}
        aria-label={p.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        title="Pull up or down. Double-click to reset."
        style={{'--turn': `${at * 270 - 135}deg`} as never}
        onPointerDown={(e) => (learning ? want() : e.currentTarget.setPointerCapture?.(e.pointerId))}
        onPointerMove={move}
        onDoubleClick={() => !learning && to(p.plain)}
        onKeyDown={press}
      />
      {p.label ?? <span>{p.name}</span>}
    </div>
  );
}

/** Steps a wheel has all around, as on a real deck. */
const AROUND = 720;

/** The jog wheel: hold the middle to scratch, or turn the edge to push the song a little. */
export function Wheel(p: {side: number; at: number; off: boolean}): JSX.Element {
  const where = p.side === 0 ? 'left' : 'right';
  const {controls, learning, wants, want} = useContext(PartsContext);
  const [touch, wheel, edge] = ['touch', 'wheel', 'edge'].map((id) => controls[`${where}.${id}`]);
  const mark = !learning ? '' : wants === `${where}.wheel` ? ' part-wanted' : ' part-learn';
  const place = (e: PointerEvent<HTMLElement>): {angle: number; far: number} => {
    const box = e.currentTarget.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
    return {angle: Math.atan2(y, x), far: Math.hypot(x, y) / (box.width / 2)};
  };
  const drag = (e: PointerEvent<HTMLElement>): void => {
    const el = e.currentTarget;
    if (el.dataset.angle === undefined) return;
    const {angle} = place(e);
    let by = angle - Number(el.dataset.angle);
    if (by > Math.PI) by -= 2 * Math.PI;
    if (by < -Math.PI) by += 2 * Math.PI;
    el.dataset.angle = String(angle);
    (el.dataset.edge === 'yes' ? edge : wheel).turn?.((by / (2 * Math.PI)) * AROUND);
  };
  const leave = (e: PointerEvent<HTMLElement>): void => {
    if (e.currentTarget.dataset.angle === undefined) return;
    delete e.currentTarget.dataset.angle;
    touch.up?.();
  };
  return (
    <div
      className={`wheel${mark}`}
      role="slider"
      tabIndex={p.off ? -1 : 0}
      aria-label={`${p.side === 0 ? 'Left' : 'Right'} wheel`}
      aria-valuenow={Math.round(p.at / 1000)}
      title="Hold the middle and turn to scratch. Turn the edge to push the song a little."
      onPointerDown={(e) => {
        if (learning) return want(`${where}.wheel`);
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const {angle, far} = place(e);
        e.currentTarget.dataset.angle = String(angle);
        e.currentTarget.dataset.edge = far > 0.78 ? 'yes' : 'no';
        if (far <= 0.78) touch.down?.();
      }}
      onPointerMove={drag}
      onPointerUp={leave}
      onPointerCancel={leave}
      onKeyDown={(e) => {
        const by = {ArrowRight: 10, ArrowLeft: -10}[e.key];
        if (by === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        edge.turn?.(by);
      }}
    >
      <span className="wheel-top" style={{transform: `rotate(${((p.at % 1800) / 1800) * 360}deg)`}} />
    </div>
  );
}
