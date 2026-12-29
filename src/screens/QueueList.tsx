import {useEffect, useRef, type JSX} from 'react';
import {useApp, usePlayer} from '../app/context';
import {isPlaying} from '../app/playing';
import {useStore} from '../store/useStore';
import {DragList} from './DragList';
import {Empty} from './parts';

/** Longer than a double-click takes. */
const HINT_MS = 450;

/** The whole queue, put in order by dragging. The playing song stays in sight. */
export function QueueList(): JSX.Element {
  const app = useApp();
  const {queue, index} = usePlayer();
  const {news} = useStore(app.view);
  const box = useRef<HTMLDivElement>(null);
  const hint = useRef(0);
  const playing = queue[index]?.key;
  useEffect(() => () => clearTimeout(hint.current), []);
  useEffect(() => {
    const el = box.current;
    const row = el?.querySelector('li[aria-current]');
    if (el && row) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, [playing]);

  /** While music plays, one click must never take it away. */
  const click = (key: string, clicks: number): void => {
    clearTimeout(hint.current);
    if (clicks === 1 && isPlaying(app.player)) {
      hint.current = window.setTimeout(() => app.notify('Double-click a song to play it now.'), HINT_MS);
    } else if (clicks < 2 || key !== playing) {
      app.player.jumpTo(key);
    }
  };
  if (queue.length === 0) return <Empty>Nothing is queued.</Empty>;
  return (
    <div className="queue-list" ref={box}>
      <DragList
        keys={queue.map((one) => one.key)}
        first={index + 1}
        current={index}
        name={(at) => queue[at].song.title}
        move={app.moveInQueue}
        row={(at) => {
          const {key, song} = queue[at];
          return (
            <>
              <button type="button" className="name" onClick={(e) => click(key, e.detail)}>
                {song.title}
              </button>
              <span className="detail">{song.id in news ? `${song.artist} · New to you` : song.artist}</span>
              <button
                type="button"
                className="still"
                aria-label={`Remove ${song.title}`}
                title="Remove"
                onClick={() => app.player.removeFromQueue(key)}
              >
                ×
              </button>
            </>
          );
        }}
      />
    </div>
  );
}
