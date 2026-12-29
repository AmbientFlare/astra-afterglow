/** An even beat: one falls at `atMs`, the first of a bar as far as can be told, then every `everyMs`. */
export interface Beat {
  atMs: number;
  everyMs: number;
}
export interface Gap {
  fromMs: number;
  toMs: number;
}
/** What has to be known about a song to mix it. */
export interface SongShape {
  /** Where the music starts, and where it stops or has faded too far to fill a room. */
  startMs: number;
  endMs: number;
  /** Dead air: at the start, at the end, and long holes in between. */
  gaps: Gap[];
  /** The beat near the start and near the end, or null when there is no steady one. */
  first: Beat | null;
  last: Beat | null;
  /** How long the song takes to get going, and how long it winds down. 0 is at full strength right to the edge. */
  calmIn?: number;
  calmOut?: number;
  /** How loud it is every WAVE_MS, 0..100, for drawing it. */
  wave?: number[];
}

/** Songs are looked at in this many samples a second: plenty for beats, and quick. */
export const LOOK_RATE = 11_025;
const PART_MS = 45_000;
const SHORT_MS = 12_000;
const SIZE = 512;
const HOP = 64;
const FRAMES = LOOK_RATE / HOP;
const SLOWEST = 65;
const FASTEST = 190;
/** How far the beats must stand out from everything between them. */
const CLEAR = 3.2;
/** A short stretch looks steady by chance more easily. */
const SHORT_CLEAR = 3.5;
const BASS_COUNTS = 2;
const BLOCK_MS = 50;
export const WAVE_MS = BLOCK_MS;
/** Compared with the loud parts of the same song. */
const SILENT = 0.004;
const FADE_MS = 5000;
const EDGE_GAP_MS = 700;
const HOLE_MS = 4000;

/** The usual fast Fourier transform, in place. */
function transform(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos((-2 * Math.PI * k) / len);
      const wi = Math.sin((-2 * Math.PI * k) / len);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const xr = re[j] * wr - im[j] * wi;
        const xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr;
        im[j] = im[i] - xi;
        re[i] += xr;
        im[i] += xi;
      }
    }
  }
}

/** How suddenly the sound gets louder at each moment, overall and in the bass. */
function hits(sound: Float32Array): {all: Float32Array; bass: Float32Array} {
  const count = Math.max(0, Math.floor((sound.length - SIZE) / HOP));
  const all = new Float32Array(count);
  const bass = new Float32Array(count);
  const before = new Float32Array(SIZE / 2);
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const edge = Float32Array.from({length: SIZE}, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  for (let f = 0; f < count; f++) {
    for (let i = 0; i < SIZE; i++) re[i] = sound[f * HOP + i] * edge[i];
    im.fill(0);
    transform(re, im);
    for (let b = 1; b < SIZE / 2; b++) {
      const now = Math.log1p(10 * Math.hypot(re[b], im[b]));
      const rise = f === 0 ? 0 : Math.max(0, now - before[b]);
      before[b] = now;
      all[f] += rise;
      if (b <= 7) bass[f] += rise;
    }
  }
  const low = standOut(bass);
  const high = standOut(all);
  // The bass drum carries the beat; hats are just as sharp but often fall between.
  const lowUsual = mean(low) || 1;
  const highUsual = mean(high) || 1;
  return {all: high.map((v, i) => v / highUsual + (BASS_COUNTS * low[i]) / lowUsual), bass: low};
}

/** Keeps only what rises above the half second around it. */
function standOut(from: Float32Array): Float32Array {
  const reach = Math.round(FRAMES / 4);
  const sums = new Float64Array(from.length + 1);
  for (let i = 0; i < from.length; i++) sums[i + 1] = sums[i] + from[i];
  const out = new Float32Array(from.length);
  for (let i = 0; i < from.length; i++) {
    const a = Math.max(0, i - reach);
    const b = Math.min(from.length, i + reach);
    out[i] = Math.max(0, from[i] - (sums[b] - sums[a]) / (b - a));
  }
  return out.map((v, i) => (v * 2 + (out[i - 1] ?? 0) + (out[i + 1] ?? 0)) / 4);
}

const mean = (of: Float32Array): number => of.reduce((a, b) => a + b, 0) / Math.max(1, of.length);

/** The average strength at every `every` frames from `at` on. */
function along(from: Float32Array, at: number, every: number): number {
  let sum = 0;
  let n = 0;
  for (let t = at; t < from.length - 1; t += every, n++) {
    const i = Math.floor(t);
    sum += from[i] + (from[i + 1] - from[i]) * (t - i);
  }
  return n === 0 ? 0 : sum / n;
}

function bestStart(from: Float32Array, every: number): {at: number; score: number} {
  let best = {at: 0, score: -1};
  for (let at = 0; at < every; at++) {
    const score = along(from, at, every);
    if (score > best.score) best = {at, score};
  }
  return best;
}

/** Most music sits near 120 a minute, which settles whether to count it single or double. */
const usualSpeed = (every: number): number => Math.exp(-0.5 * (Math.log2((FRAMES * 60) / every / 120) / 0.8) ** 2);

/** The likeliest numbers of frames between beats, roughly. */
function roughBeats(all: Float32Array): number[] {
  const slowest = Math.floor((FRAMES * 60) / SLOWEST);
  const alike = Array.from({length: slowest * 4 + 1}, (_, lag) => {
    let sum = 0;
    for (let i = lag; i < all.length; i++) sum += all[i] * all[i - lag];
    return sum / Math.max(1, all.length - lag);
  });
  const scores = alike.map((_, lag) =>
    lag < (FRAMES * 60) / FASTEST || lag > slowest
      ? 0
      : (alike[lag] + 0.5 * alike[lag * 2] + 0.25 * alike[lag * 4]) * usualSpeed(lag),
  );
  return scores
    .map((score, lag) => ({score, lag}))
    .filter(({score, lag}) => score > 0 && score >= (scores[lag - 1] ?? 0) && score > (scores[lag + 1] ?? 0))
    .sort((x, y) => y.score - x.score)
    .slice(0, 5)
    .map(({lag}) => lag);
}

/** The steady beat of a stretch of sound, or null. */
export function findBeat(sound: Float32Array, clear = CLEAR): Beat | null {
  if (sound.length < (SHORT_MS / 1000) * LOOK_RATE) return null;
  const {all, bass} = hits(sound);
  const usual = mean(all);
  if (usual <= 0) return null;
  let every = 0;
  let best = {at: 0, score: -1};
  let most = -1;
  for (const rough of roughBeats(all)) {
    for (let step = -60; step <= 60; step++) {
      const tryEvery = rough * (1 + step * 0.0003);
      const found = bestStart(all, tryEvery);
      const score = found.score * usualSpeed(tryEvery) ** 0.5;
      if (score > most) [most, best, every] = [score, found, tryEvery];
    }
  }
  if (best.score < usual * clear) return null;
  // A live drummer wanders, and then some stretches have their beat somewhere else.
  const size = Math.floor(all.length / 4);
  for (let from = 0; from + size <= all.length; from += size) {
    const part = all.subarray(from, from + size);
    const own = bestStart(part, every);
    if (own.score < mean(part) * CLEAR) continue;
    const off = (((from + own.at - best.at) / every) % 1 + 1) % 1;
    if (Math.min(off, 1 - off) > 0.08) return null;
  }
  // The bass drum is usually strongest on the first beat of the bar.
  let bar = 0;
  let strongest = -1;
  for (let i = 0; i < 4; i++) {
    const score = along(bass, best.at + i * every, every * 4);
    if (score > strongest * 1.02) [strongest, bar] = [score, i];
  }
  const ms = 1000 / FRAMES;
  return {atMs: (best.at + bar * every) * ms + (SIZE / 2 / LOOK_RATE) * 1000, everyMs: every * ms};
}

/** The block after the last one that is louder than `level`. */
const lastAbove = (loud: number[], level: number): number => loud.reduce((found, v, i) => (v > level ? i + 1 : found), 0);

/** A fade-out is over once it is well down. A quiet last part that goes on is still music. */
function musicEnd(loud: number[], full: number): number {
  const down = lastAbove(loud, full * 0.25);
  const gone = lastAbove(loud, full * 0.125);
  return (gone - down) * BLOCK_MS <= FADE_MS ? down : gone;
}

/** A pause in the middle has to be long to count: short ones belong to the song. */
function silences(loud: number[], level: number, allMs: number): Gap[] {
  const gaps: Gap[] = [];
  let from = -1;
  for (let i = 0; i <= loud.length; i++) {
    const silent = i < loud.length && loud[i] <= level;
    if (silent && from < 0) from = i;
    if (silent || from < 0) continue;
    const atEdge = from === 0 || i === loud.length;
    const gap = {fromMs: from * BLOCK_MS, toMs: i === loud.length ? allMs : i * BLOCK_MS};
    if (gap.toMs - gap.fromMs >= (atEdge ? EDGE_GAP_MS : HOLE_MS)) gaps.push(gap);
    from = -1;
  }
  return gaps;
}

/** How long the first and the last part stay well under the usual loudness, second by second. */
function calmEdges(loud: number[], full: number, from: number, to: number): {calmIn: number; calmOut: number} {
  const second = 1000 / BLOCK_MS;
  const strong: number[] = [];
  for (let i = from; i + second <= to; i += second / 4) {
    const sum = loud.slice(i, i + second).reduce((a, b) => a + b, 0);
    if (sum / second > full * 0.45) strong.push(i);
  }
  if (strong.length === 0) return {calmIn: 0, calmOut: 0};
  return {calmIn: (strong[0] - from) * BLOCK_MS, calmOut: Math.max(0, to - strong[strong.length - 1] - second) * BLOCK_MS};
}

/** `sound` is one channel at LOOK_RATE. */
export function shapeOf(sound: Float32Array): SongShape {
  const block = Math.round((LOOK_RATE * BLOCK_MS) / 1000);
  const loud: number[] = [];
  for (let i = 0; i + block <= sound.length; i += block) {
    let sum = 0;
    for (let j = i; j < i + block; j++) sum += sound[j] * sound[j];
    loud.push(Math.sqrt(sum / block));
  }
  const full = loud.slice().sort((a, b) => a - b)[Math.floor(loud.length * 0.9)] ?? 0;
  const allMs = (sound.length / LOOK_RATE) * 1000;
  const start = loud.findIndex((v) => v > full * 0.02);
  if (full <= 0 || start < 0) return {startMs: 0, endMs: allMs, gaps: [], first: null, last: null};
  const startMs = start * BLOCK_MS;
  const endMs = musicEnd(loud, full) * BLOCK_MS;
  const part = (fromMs: number, toMs: number, clear: number): Beat | null => {
    const at = (ms: number): number => Math.round((ms / 1000) * LOOK_RATE);
    const beat = findBeat(sound.subarray(at(fromMs), at(toMs)), clear);
    return beat && {...beat, atMs: beat.atMs + fromMs};
  };
  // A long look is the most exact, but a break or a slow ending can spoil it.
  const near = (find: (ms: number, clear: number) => Beat | null): Beat | null =>
    find(PART_MS, CLEAR) ?? find(PART_MS / 2, SHORT_CLEAR);
  return {
    startMs,
    endMs,
    gaps: silences(loud, full * SILENT, allMs),
    wave: loud.map((v) => Math.min(100, Math.round((v / full) * 80))),
    ...calmEdges(loud, full, start, Math.round(endMs / BLOCK_MS)),
    first: near((ms, clear) => part(startMs, Math.min(endMs, startMs + ms), clear)),
    last: near((ms, clear) => part(Math.max(startMs, endMs - ms), endMs, clear)),
  };
}
