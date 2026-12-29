import {createContext, useContext, useEffect, useRef, useState, type JSX} from 'react';
import type {ShowState} from '../contracts';
import {BINS, type Hearing} from '../sound/output';
import type {FindArt} from './art';
import {createPainter, type Painter} from './painter';

export interface VisualTools {
  hearing: Hearing;
  find: FindArt;
  /** One of the person's pictures or clips would not open. */
  onBad(address: string): void;
}
/** Empty in tests, where nothing can be drawn. */
export const VisualContext = createContext<VisualTools | null>(null);

/** The visual itself. It fills whatever it is put in. */
export function Visual({state}: {state: ShowState}): JSX.Element {
  const tools = useContext(VisualContext);
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<Painter | null>(null);
  const latest = useRef(state);
  latest.current = state;
  // The graphics card can drop a picture, after sleep for example. A new canvas starts over.
  const [round, setRound] = useState(0);

  useEffect(() => {
    const on = canvas.current;
    if (tools === null || on === null) return;
    let request = 0;
    const smooth = new Uint8Array(BINS);
    const raw = new Uint8Array(BINS);
    const lost = (): void => setRound((n) => n + 1);
    on.addEventListener('webglcontextlost', lost);
    try {
      const made = createPainter(on, tools.find, tools.onBad);
      painter.current = made;
      made.set(latest.current);
      const draw = (ms: number): void => {
        request = requestAnimationFrame(draw);
        if (latest.current.black) return;
        if (latest.current.playing) tools.hearing.hear(smooth, raw);
        else {
          smooth.fill(0);
          raw.fill(0);
        }
        made.frame(ms, smooth, raw);
      };
      request = requestAnimationFrame(draw);
    } catch (e) {
      console.warn('The visual stopped.', e);
    }
    return () => {
      cancelAnimationFrame(request);
      on.removeEventListener('webglcontextlost', lost);
      painter.current?.close();
      painter.current = null;
    };
  }, [tools, round]);

  const key = JSON.stringify(state);
  useEffect(() => painter.current?.set(latest.current), [key]);

  return <canvas key={round} ref={canvas} className="canvas" style={{visibility: state.black ? 'hidden' : 'visible'}} />;
}
