import type {MusicServer, Song} from '../core/types';
import type {Ending} from './taste';

const PROGRESS_MS = 10_000;

/** Tells the server what is being heard. A server that does not answer never disturbs playback. */
export class Reporter {
  private song: Song | null = null;
  private playedMs = 0;
  private positionMs = 0;
  private sinceReport = 0;
  private paused = false;

  constructor(
    private readonly server: () => MusicServer | null,
    private readonly ended: (song: Song, playedMs: number, how: Ending) => void = () => undefined,
  ) {}

  /** Sound of this song reached the person; ends the one before it. */
  begin(song: Song, positionMs: number): void {
    this.end();
    this.song = song;
    this.playedMs = 0;
    this.sinceReport = 0;
    this.paused = false;
    this.positionMs = positionMs;
    this.send('start');
  }
  heard(ms: number, positionMs: number): void {
    if (!this.song) {
      return;
    }
    this.playedMs += ms;
    this.sinceReport += ms;
    this.positionMs = positionMs;
    if (this.paused || this.sinceReport >= PROGRESS_MS) {
      this.paused = false;
      this.send('progress');
    }
  }
  moved(positionMs: number): void {
    this.positionMs = positionMs;
  }
  pause(): void {
    if (this.song && !this.paused) {
      this.paused = true;
      this.send('pause');
    }
  }
  end(how: Ending = 'other'): void {
    if (this.song) {
      this.ended(this.song, this.playedMs, how);
      this.send('stop');
      this.song = null;
    }
  }
  /** A song heard from start to end while the app was asleep. */
  whole(song: Song): void {
    this.begin(song, 0);
    this.playedMs = this.positionMs = song.durationMs;
    this.end('finished');
  }

  private send(type: 'start' | 'progress' | 'pause' | 'stop'): void {
    this.sinceReport = 0;
    const server = this.server();
    if (!server || !this.song) {
      return;
    }
    const event = {song: this.song, type, positionMs: Math.round(this.positionMs), playedMs: Math.round(this.playedMs)};
    try {
      server.report(event).catch(() => undefined);
    } catch {
      // Same as a rejected report.
    }
  }
}
