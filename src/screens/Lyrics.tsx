import {useEffect, useRef, useState, type JSX} from 'react';
import {useApp, usePlayer, useServer} from '../app/context';
import {findLyrics, findWords} from '../app/lyrics';
import {hasWords, isTimed, type WordLine} from '../servers/lrclib';
import type {LyricLine, Song} from '../shared';
import {Await} from './parts';
import {useLoad} from './useLoad';

/** Nobody is asked online about a song until `open`. */
export function Lyrics(p: {song: Song; open: boolean}): JSX.Element {
  const app = useApp();
  const server = useServer();
  // Stays on once opened, so the words do not vanish while they fade out.
  const opened = useRef(false);
  opened.current ||= p.open;
  const online = opened.current;
  const loaded = useLoad(
    () => findLyrics(server, p.song, online ? app.lookForLyrics() : null),
    [server, p.song.id, online],
  );
  // The server's own lines show at once; the words follow when they are found.
  const [worded, setWorded] = useState<WordLine[] | null>(null);
  const own = loaded.data;
  useEffect(() => {
    const look = online ? app.lookForLyrics() : null;
    if (own === undefined || look === null || !isTimed(own) || hasWords(own)) return;
    let live = true;
    void findWords(own, p.song, look).then((lines) => {
      if (live) setWorded(lines);
    });
    return () => {
      live = false;
    };
  }, [own]);
  return (
    <section className="lyrics" aria-label="Lyrics">
      <Await from={loaded}>
        {(lines) => (lines.length === 0 ? <p className="empty">No lyrics for this song.</p> : <Lines lines={worded ?? lines} />)}
      </Await>
    </section>
  );
}

/** The last line that has started; -1 before the first, or without timing. */
export function currentLine(lines: LyricLine[], positionMs: number): number {
  let current = -1;
  lines.forEach((line, i) => {
    if (line.atMs !== undefined && line.atMs <= positionMs) current = i;
  });
  return current;
}

const TICK_MS = 50;

/** Where the song is in these lines or words. Draws again only when that changes. */
function usePlace(lines: LyricLine[]): number {
  const {player} = useApp();
  usePlayer();
  const [, setAt] = useState(-1);
  useEffect(() => {
    const timer = setInterval(() => setAt(currentLine(lines, player.position().positionMs)), TICK_MS);
    return () => clearInterval(timer);
  }, [player, lines]);
  return currentLine(lines, player.position().positionMs);
}

/** The line being sung: the words that are still to come stay dim. */
function Words(p: {words: NonNullable<WordLine['words']>}): JSX.Element {
  const at = usePlace(p.words);
  return (
    <>
      {p.words.map((word, i) => (
        <span key={i} className={i > at ? 'word later' : 'word'}>
          {word.text}
        </span>
      ))}
    </>
  );
}

function Lines(p: {lines: WordLine[]}): JSX.Element {
  const at = usePlace(p.lines);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (box.current === null || now.current === null) return;
    // Only this box scrolls; scrollIntoView would move the whole page too.
    const top = now.current.offsetTop - box.current.clientHeight / 3;
    box.current.scrollTo?.({top, behavior: 'smooth'});
  }, [at]);
  const timed = isTimed(p.lines);
  return (
    <div className={timed ? 'lines timed' : 'lines'} ref={box}>
      {p.lines.map((line, i) => (
        <p key={i} ref={i === at ? now : undefined} aria-current={i === at ? 'true' : undefined}>
          {i === at && line.words !== undefined ? <Words words={line.words} /> : line.text}
        </p>
      ))}
    </div>
  );
}
