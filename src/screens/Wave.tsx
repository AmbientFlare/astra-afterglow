import {useEffect, useRef, type JSX, type PointerEvent} from 'react';
import type {Desk} from '../app/desk';
import {WAVE_MS} from '../sound/shape';

/** How much of the song the close view shows before and after now. */
const CLOSE_MS = 5000;
const DRAW_MS = 40;

/** Draws one deck: its whole song with the marks, or the seconds around now with the beats. */
function draw(on: HTMLCanvasElement, desk: Desk, side: number, close: boolean): void {
  const pen = on.getContext('2d');
  if (pen === null) return;
  const [wide, tall] = [on.clientWidth * devicePixelRatio, on.clientHeight * devicePixelRatio].map(Math.round);
  if (wide === 0) return;
  if (on.width !== wide || on.height !== tall) [on.width, on.height] = [wide, tall];
  pen.clearRect(0, 0, wide, tall);
  const deck = desk.decks()[side];
  if (deck.key === '') return;
  const wave = desk.shape(deck.url)?.wave ?? [];
  const [from, to] = close ? [deck.positionMs - CLOSE_MS, deck.positionMs + CLOSE_MS] : [0, Math.max(1, deck.durationMs)];
  const x = (ms: number): number => ((ms - from) / (to - from)) * wide;
  const line = (ms: number, color: string, width: number, high = 1): void => {
    pen.fillStyle = color;
    pen.fillRect(Math.round(x(ms) - width / 2), tall * (1 - high), width, tall * high);
  };
  const step = 2 * devicePixelRatio;
  for (let px = 0; px < wide; px += step) {
    const [a, b] = [px, px + step].map((one) => Math.floor((from + (one / wide) * (to - from)) / WAVE_MS));
    let loud = 0;
    for (let i = Math.max(0, a); i <= b && i < wave.length; i++) loud = Math.max(loud, wave[i]);
    pen.fillStyle = from + (px / wide) * (to - from) < deck.positionMs ? '#7c6bb0' : '#b9a6ff';
    const high = (loud / 100) * tall;
    pen.fillRect(px, (tall - high) / 2, step - devicePixelRatio / 2, high);
  }
  const loop = desk.free()?.view(side).loop;
  if (loop) {
    pen.fillStyle = loop.on ? '#5dff9a45' : '#ffffff20';
    pen.fillRect(x(loop.fromMs), 0, Math.max(2, x(loop.toMs) - x(loop.fromMs)), tall);
  }
  const {beat} = deck;
  if (close && beat !== null) {
    for (let n = Math.ceil((from - beat.atMs) / beat.everyMs); beat.atMs + n * beat.everyMs < to; n++) {
      line(beat.atMs + n * beat.everyMs, n % 4 === 0 ? '#fff' : '#ffffff70', devicePixelRatio * (n % 4 === 0 ? 2 : 1), n % 4 === 0 ? 1 : 0.3);
    }
  }
  for (const cue of desk.marks.get(deck.url).cues) if (cue !== null) line(cue.ms, cue.color, 3 * devicePixelRatio);
  line(deck.positionMs, '#ff5d5d', 2 * devicePixelRatio);
}

export function Wave({desk, side, close, label}: {desk: Desk; side: number; close: boolean; label: string}): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const timer = setInterval(() => canvas.current && canvas.current.offsetParent !== null && draw(canvas.current, desk, side, close), DRAW_MS);
    return () => clearInterval(timer);
  }, [desk, side, close]);
  const jump = (e: PointerEvent<HTMLCanvasElement>): void => {
    const deck = desk.decks()[side];
    const box = e.currentTarget.getBoundingClientRect();
    if (deck.key === '' || box.width === 0) return;
    const at = (e.clientX - box.left) / box.width;
    desk.jumpTo(side, Math.max(0, close ? deck.positionMs + (at * 2 - 1) * CLOSE_MS : at * deck.durationMs));
  };
  return <canvas ref={canvas} className={close ? 'wave wave-close' : 'wave'} role="img" aria-label={label} onPointerDown={jump} />;
}
