import {useEffect, useRef, useState, type JSX, type PointerEvent, type ReactNode} from 'react';

/** Moving less than this is a click. */
const SLOP_PX = 5;
/** This close to the edge, the list scrolls by itself. */
const EDGE_PX = 48;

interface Drag {
  key: string;
  from: number;
  to: number;
  startY: number;
  y: number;
  rows: Array<{mid: number; height: number}>;
  row: HTMLElement;
  scroller: HTMLElement;
  /** False until the pointer moved far enough. */
  on: boolean;
}

function scrollerOf(el: HTMLElement): HTMLElement {
  for (let at: HTMLElement | null = el; at !== null; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return el;
}

/**
 * A list put in order by dragging: a mouse takes a row anywhere, a finger takes
 * its grip. With keys or a controller, choose the grip, go up or down, and
 * choose it again.
 */
export function DragList(p: {
  keys: string[];
  /** Rows before this one stay where they are. */
  first?: number;
  current?: number;
  className?: string;
  name(at: number): string;
  row(at: number): ReactNode;
  move(key: string, to: number): void;
}): JSX.Element {
  const first = p.first ?? 0;
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const [look, setLook] = useState<{from: number; to: number; height: number} | null>(null);
  /** The place of the row being moved with keys. */
  const [lifted, setLifted] = useState<number | null>(null);
  const latest = useRef({...p, first});
  latest.current = {...p, first};

  const follow = (): void => {
    const d = drag.current;
    if (d === null || !d.on) return;
    const dy = d.y + d.scroller.scrollTop - d.startY;
    d.row.style.transform = `translateY(${dy}px)`;
    // A neighbour makes room once the held row covers half of it.
    const mid = d.rows[d.from].mid + dy;
    const half = d.rows[d.from].height / 2;
    let to = d.from;
    while (to < d.rows.length - 1 && mid + half > d.rows[to + 1].mid) to++;
    while (to > latest.current.first && mid - half < d.rows[to - 1].mid) to--;
    if (to !== d.to) {
      d.to = to;
      setLook({from: d.from, to, height: d.rows[d.from].height});
    }
  };
  const drop = (keep: boolean): void => {
    const d = drag.current;
    drag.current = null;
    if (d === null || !d.on) return;
    d.row.style.transform = '';
    // A click from letting go comes at once, or not at all.
    setTimeout(() => (dragged.current = false));
    setLook(null);
    // The music may have gone on in the meantime.
    const {keys, first: least, move} = latest.current;
    if (keep && d.to !== d.from && keys[d.from] === d.key && Math.min(d.from, d.to) >= least) move(d.key, d.to);
  };

  const dragging = look !== null;
  useEffect(() => {
    if (!dragging) return;
    let frame = requestAnimationFrame(function step() {
      const d = drag.current;
      if (d !== null) {
        const box = d.scroller.getBoundingClientRect();
        const over = Math.max(0, d.y - (box.bottom - EDGE_PX)) - Math.max(0, box.top + EDGE_PX - d.y);
        if (over !== 0) {
          d.scroller.scrollTop += Math.max(-14, Math.min(14, over / 3));
          follow();
        }
      }
      frame = requestAnimationFrame(step);
    });
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      drop(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
    };
    // Both only read refs.
  }, [dragging]);

  // input.ts asks the focused item first, before the arrows move the focus.
  useEffect(() => {
    const el = list.current;
    if (el === null || lifted === null) return;
    const onNudge = (e: Event): void => {
      const direction = (e as CustomEvent<string>).detail;
      if (!(e.target instanceof Element) || !e.target.matches('.grip')) return;
      e.preventDefault();
      const {keys, first: least, move} = latest.current;
      const to = lifted + (direction === 'up' ? -1 : direction === 'down' ? 1 : 0);
      if (to === lifted || to < least || to >= keys.length) return;
      move(keys[lifted], to);
      setLifted(to);
    };
    el.addEventListener('nudge', onNudge);
    return () => el.removeEventListener('nudge', onNudge);
  }, [lifted]);
  const order = p.keys.join('\n');
  useEffect(() => {
    if (lifted !== null) list.current?.children[lifted]?.querySelector<HTMLElement>('.grip')?.focus();
  }, [lifted, order]);

  const onDown = (e: PointerEvent<HTMLLIElement>, at: number): void => {
    dragged.current = false;
    if (e.button !== 0 || at < first || !(e.target instanceof Element) || list.current === null) return;
    const onGrip = e.target.closest('.grip') !== null;
    if (e.target.closest('.still') !== null || (e.pointerType === 'touch' && !onGrip)) return;
    const scroller = scrollerOf(list.current);
    drag.current = {
      key: p.keys[at],
      from: at,
      to: at,
      startY: e.clientY + scroller.scrollTop,
      y: e.clientY,
      rows: [],
      row: e.currentTarget,
      scroller,
      on: false,
    };
  };
  const onMove = (e: PointerEvent<HTMLOListElement>): void => {
    const d = drag.current;
    if (d === null) return;
    // Let go outside the window.
    if (e.buttons === 0) return drop(false);
    d.y = e.clientY;
    if (!d.on) {
      if (Math.abs(d.y + d.scroller.scrollTop - d.startY) < SLOP_PX) return;
      d.on = true;
      dragged.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      d.rows = Array.from(e.currentTarget.children, (row) => {
        const {top, height} = row.getBoundingClientRect();
        return {mid: top + d.scroller.scrollTop + height / 2, height};
      });
      setLifted(null);
      setLook({from: d.from, to: d.from, height: d.rows[d.from].height});
    }
    follow();
  };

  const shift = (at: number): string | undefined => {
    if (look === null || at === look.from) return undefined;
    if (at > look.from && at <= look.to) return `translateY(${-look.height}px)`;
    if (at < look.from && at >= look.to) return `translateY(${look.height}px)`;
    return undefined;
  };
  return (
    <ol
      ref={list}
      className={`drag-list ${p.className ?? ''}${dragging ? ' dragging' : ''}`}
      onPointerMove={onMove}
      onPointerUp={() => drop(true)}
      onPointerCancel={() => drop(false)}
      onClickCapture={(e) => {
        // Letting go of a row is not a click on it.
        if (!dragged.current) return;
        dragged.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {p.keys.map((key, at) => (
        <li
          key={key}
          className={look?.from === at ? 'held' : undefined}
          style={look === null || look.from === at ? undefined : {transform: shift(at)}}
          aria-current={at === p.current ? 'true' : undefined}
          onPointerDown={(e) => onDown(e, at)}
        >
          {at < first ? (
            <span />
          ) : (
            <button
              type="button"
              className="grip"
              aria-label={`Move ${p.name(at)}`}
              aria-pressed={lifted === at}
              title="Drag to move"
              onClick={(e) => {
                // Only keys and controllers: with a mouse, it is dragged.
                if (e.detail === 0) setLifted(lifted === at ? null : at);
              }}
              onBlur={(e) => {
                if (e.relatedTarget !== null && !(e.relatedTarget as Element).matches('.grip')) setLifted(null);
              }}
            >
              <svg viewBox="0 0 10 16" aria-hidden="true">
                <path d="M2 2h.01M8 2h.01M2 8h.01M8 8h.01M2 14h.01M8 14h.01" />
              </svg>
            </button>
          )}
          {p.row(at)}
        </li>
      ))}
    </ol>
  );
}
