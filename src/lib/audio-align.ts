// Line a video up with a song by its own sound: when the video's soundtrack is the song (a performance filmed with a
// camera, the official video), the rhythm of both is the same. Each is turned into an onset envelope (how much new
// sound starts in each 10 ms, across a few frequency bands); 6 s stretches of the video, one every second, are slid
// along the song to where they match best (findSegments). Runs of stretches agreeing on the offset are where the song
// plays in the video: their edges are found to a quarter of a second, a drifting run (a live band) is split into
// pieces that keep time, and each offset is then refined on the raw sound with GCC-PHAT (refineOffset) to well under
// a millisecond. Pure maths, tested in audio-align.test.ts; decoding the files is src/app/api/lyric-video/align/route.ts.

export const FRAMES_PER_SECOND = 100;
const BANDS = 6;
const AGREE_FRAMES = 4; // stretches within 40 ms of each other agree

/** In-place radix-2 FFT (inverse with `inverse`, not scaled). The length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(n, 2)));

/**
 * How much new sound starts in each 10 ms of `samples` (mono, `rate` Hz): the rise in loudness in each of a few
 * frequency bands, added up, then evened out (the slow loudness trend removed, scaled to unit spread).
 */
export function onsetEnvelope(samples: Float32Array, rate: number): Float32Array {
  const hop = Math.round(rate / FRAMES_PER_SECOND);
  const size = pow2(rate * 0.032);
  const frames = Math.max(Math.floor((samples.length - size) / hop) + 1, 0);
  const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  // Band edges in FFT bins, spaced evenly on a log scale from 60 Hz to just under half the rate.
  const lo = Math.log(60);
  const hi = Math.log(rate / 2 - 1);
  const edges = Array.from({ length: BANDS + 1 }, (_, b) => Math.min(Math.round((Math.exp(lo + ((hi - lo) * b) / BANDS) / rate) * size), size / 2));
  const env = new Float32Array(frames);
  const prev = new Float64Array(BANDS);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < size; i++) {
      re[i] = samples[f * hop + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let k = edges[b]; k < Math.max(edges[b + 1], edges[b] + 1); k++) e += re[k] * re[k] + im[k] * im[k];
      const level = Math.log1p(1000 * e);
      if (f > 0) flux += Math.max(level - prev[b], 0);
      prev[b] = level;
    }
    env[f] = flux;
  }
  return evenOut(env);
}

/** Take away a 1-second moving average, then scale to unit spread (silence stays 0). */
function evenOut(env: Float32Array): Float32Array {
  const half = FRAMES_PER_SECOND / 2;
  const sums = new Float64Array(env.length + 1);
  for (let i = 0; i < env.length; i++) sums[i + 1] = sums[i] + env[i];
  const out = new Float32Array(env.length);
  for (let i = 0; i < env.length; i++) {
    const a = Math.max(i - half, 0);
    const b = Math.min(i + half, env.length);
    out[i] = env[i] - (sums[b] - sums[a]) / (b - a);
  }
  let sq = 0;
  for (const v of out) sq += v * v;
  const sd = Math.sqrt(sq / Math.max(out.length, 1));
  if (sd > 1e-9) for (let i = 0; i < out.length; i++) out[i] /= sd;
  return out;
}

/**
 * Where `part` (a stretch of the video's envelope) fits best in `song`: the song frame it starts at (with a fraction,
 * from the peak's neighbours) and how well it fits there (normalised correlation, 0–1).
 */
export function bestFit(song: Float32Array, part: Float32Array): { at: number; score: number } | null {
  const w = part.length;
  if (w < 10 || song.length < w) return null;
  const n = pow2(song.length + w);
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  ar.set(song);
  br.set(part);
  fft(ar, ai);
  fft(br, bi);
  // song × conj(part): the correlation at every lag.
  for (let k = 0; k < n; k++) {
    const r = ar[k] * br[k] + ai[k] * bi[k];
    const i = ai[k] * br[k] - ar[k] * bi[k];
    ar[k] = r;
    ai[k] = i;
  }
  fft(ar, ai, true);
  let partNorm = 0;
  for (const v of part) partNorm += v * v;
  if (partNorm < 1e-9) return null;
  // The song's energy under the part at each lag, for a correlation that loud passages don't win by being loud.
  const sq = new Float64Array(song.length + 1);
  for (let i = 0; i < song.length; i++) sq[i + 1] = sq[i] + song[i] * song[i];
  const score = (lag: number) => {
    const e = sq[lag + w] - sq[lag];
    return e > 1e-9 ? ar[lag] / n / Math.sqrt(e * partNorm) : 0;
  };
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = 0; lag <= song.length - w; lag++) {
    const s = score(lag);
    if (s > bestScore) {
      bestScore = s;
      best = lag;
    }
  }
  if (best < 0) return null;
  // A fraction of a frame from the shape of the peak.
  let at = best;
  if (best > 0 && best < song.length - w) {
    const [y0, y1, y2] = [score(best - 1), bestScore, score(best + 1)];
    const d = y0 - 2 * y1 + y2;
    if (d < 0) at += Math.max(Math.min((0.5 * (y0 - y2)) / d, 0.5), -0.5);
  }
  return { at, score: bestScore };
}

/** Normalised correlation (−1–1) of `video[t, t+len)` with the song `offset` frames later; 0 where either is silent. */
export function localScore(song: Float32Array, video: Float32Array, offset: number, t: number, len: number) {
  const o = Math.round(offset);
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = Math.max(t, -o, 0); i < Math.min(t + len, video.length, song.length - o); i++) {
    const x = video[i];
    const y = song[i + o];
    xy += x * y;
    xx += x * x;
    yy += y * y;
  }
  return xx > 1e-9 && yy > 1e-9 ? xy / Math.sqrt(xx * yy) : 0;
}

/**
 * The song's onset envelope, ready to have many stretches of the same length slid along it: its spectrum and running
 * energy are worked out once (a 10-minute video is ~600 stretches).
 */
export class SongMatcher {
  private readonly n: number;
  private readonly sr: Float64Array;
  private readonly si: Float64Array;
  private readonly sq: Float64Array;
  constructor(
    readonly song: Float32Array,
    readonly width: number,
  ) {
    this.n = pow2(song.length + width);
    this.sr = new Float64Array(this.n);
    this.si = new Float64Array(this.n);
    this.sr.set(song);
    fft(this.sr, this.si);
    this.sq = new Float64Array(song.length + 1);
    for (let i = 0; i < song.length; i++) this.sq[i + 1] = this.sq[i] + song[i] * song[i];
  }

  /** Where `part` (exactly `width` frames) fits best: the song frame it starts at and how well (0–1). */
  fit(part: Float32Array): { at: number; score: number } | null {
    const { n, song, sq } = this;
    const w = part.length;
    if (w !== this.width || song.length < w) return null;
    let partNorm = 0;
    for (const v of part) partNorm += v * v;
    if (partNorm < 1e-9) return null;
    const br = new Float64Array(n);
    const bi = new Float64Array(n);
    br.set(part);
    fft(br, bi);
    for (let k = 0; k < n; k++) {
      const r = this.sr[k] * br[k] + this.si[k] * bi[k];
      const i = this.si[k] * br[k] - this.sr[k] * bi[k];
      br[k] = r;
      bi[k] = i;
    }
    fft(br, bi, true);
    const score = (lag: number) => {
      const e = sq[lag + w] - sq[lag];
      return e > 1e-9 ? br[lag] / n / Math.sqrt(e * partNorm) : 0;
    };
    let best = -1;
    let bestScore = -Infinity;
    for (let lag = 0; lag <= song.length - w; lag++) {
      const s = score(lag);
      if (s > bestScore) {
        bestScore = s;
        best = lag;
      }
    }
    if (best < 0) return null;
    let at = best;
    if (best > 0 && best < song.length - w) {
      const [y0, y1, y2] = [score(best - 1), bestScore, score(best + 1)];
      const d = y0 - 2 * y1 + y2;
      if (d < 0) at += Math.max(Math.min((0.5 * (y0 - y2)) / d, 0.5), -0.5);
    }
    return { at, score: bestScore };
  }
}

/** A stretch of the video where its sound is the song: video frames [start, end), the song `offset` frames later. */
export type Segment = { start: number; end: number; offset: number; score: number };

export type SegmentResult = {
  segments: Segment[];
  /** Stretches of the video with sound that were compared. */
  windows: number;
  /** The share of them inside a segment (0–1). */
  matched: number;
};

const SEG_WINDOW = 6 * FRAMES_PER_SECOND; // each stretch compared on its own
const SEG_HOP = FRAMES_PER_SECOND; // one every second
const SEG_MIN_SCORE = 0.25; // a stretch below this didn't find the song
const SEG_GAP = 2; // stretches that may miss (a shout, a cough) before a run ends
const SEG_MIN_WINDOWS = 3; // a run shorter than this is chance
const DRIFT_FRAMES = 3; // a run whose offset moves more than 30 ms is split, so each piece is in time (a live band)
const EDGE_STEP = FRAMES_PER_SECOND / 4;

/**
 * Where in the video the song plays, and where each of those stretches falls in the song. Stretches of 6 s, one every
 * second, are each slid along the song; consecutive ones agreeing on the offset make a run (a recording with a cut,
 * or two takes, makes several). A run whose offset drifts is split into pieces that each keep time; each run's start
 * and end are found to within a quarter of a second, so talking before or after the song isn't put on it.
 * Null when the video is silent.
 */
export function findSegments(song: Float32Array, video: Float32Array): SegmentResult | null {
  const w = Math.min(SEG_WINDOW, video.length, song.length);
  if (w < FRAMES_PER_SECOND * 2) return null;
  const matcher = new SongMatcher(song, w);
  type Hit = { s: number; offset: number; score: number };
  const hits: (Hit | null)[] = [];
  let windows = 0;
  for (let s = 0; s + w <= video.length; s += SEG_HOP) {
    const part = video.subarray(s, s + w);
    let energy = 0;
    for (const v of part) energy += v * v;
    if (energy / w < 0.05) {
      hits.push(null);
      continue;
    }
    windows++;
    const fit = matcher.fit(part);
    hits.push(fit && fit.score > SEG_MIN_SCORE ? { s, offset: fit.at - s, score: fit.score } : null);
  }
  if (!windows) return null;

  // Runs of stretches that agree, allowing a few misses.
  const runs: Hit[][] = [];
  let run: Hit[] = [];
  let misses = 0;
  const close = () => {
    if (run.length >= SEG_MIN_WINDOWS) runs.push(run);
    run = [];
    misses = 0;
  };
  for (const h of hits) {
    const last = run[run.length - 1];
    if (h && (!last || Math.abs(h.offset - last.offset) <= AGREE_FRAMES)) {
      run.push(h);
      misses = 0;
    } else if (run.length && ++misses > SEG_GAP) {
      close();
      if (h) run.push(h);
    } else if (!run.length && h) run.push(h);
  }
  close();

  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const segments: Segment[] = [];
  for (const r of runs) {
    // Split where the offset has drifted, so each piece keeps time.
    const parts: Hit[][] = [[r[0]]];
    for (const h of r.slice(1)) {
      const cur = parts[parts.length - 1];
      if (Math.abs(h.offset - cur[0].offset) > DRIFT_FRAMES) parts.push([h]);
      else cur.push(h);
    }
    parts.forEach((p, i) => {
      const offset = median(p.map((h) => h.offset));
      // Inside a run, pieces meet in the middle of the stretch where the next one begins; the run's own edges are found below.
      let start = i === 0 ? p[0].s : p[0].s + w / 2;
      let end = i === parts.length - 1 ? p[p.length - 1].s + w : parts[i + 1][0].s + w / 2;
      const span: [number, number] = [start, end];
      if (i === 0) start = findEdge(song, video, offset, start, -1, w, span);
      if (i === parts.length - 1) end = findEdge(song, video, offset, end, 1, w, span);
      if (end - start >= FRAMES_PER_SECOND) segments.push({ start, end, offset, score: p.reduce((n, h) => n + h.score, 0) / p.length });
    });
  }
  // A run much weaker than the best is chance (a rhythm that happens to line up), not another take.
  const top = Math.max(0, ...segments.map((g) => g.score));
  const kept = withoutOverlaps(segments.filter((g) => g.score >= top / 2));
  const inside = hits.filter((h) => h && kept.some((g) => h.s >= g.start - w / 2 && h.s + w <= g.end + w / 2)).length;
  return { segments: kept, windows, matched: Math.min(inside / windows, 1) };
}

/**
 * How well the video matches the song `offset` frames later in the second around frame c (normalised, so one loud
 * sound in the room can't pass for the song).
 */
function matchProfile(song: Float32Array, video: Float32Array, offset: number) {
  const half = FRAMES_PER_SECOND / 2;
  return (c: number) => localScore(song, video, offset, c - half, 2 * half);
}

/**
 * Where the song really starts (dir −1) or stops (dir +1) near `edge`: the stretches only say it's somewhere within
 * their 6 s. At the offset, a second of the video matches the song well where it is the song and hardly elsewhere;
 * the edge is where that changes from above half its level inside the song to below. Searched up to a stretch's
 * width either side.
 */
function findEdge(song: Float32Array, video: Float32Array, offset: number, edge: number, dir: -1 | 1, w: number, run: [number, number]) {
  const avg = matchProfile(song, video, offset);
  // The level inside: the median of the run's 1 s averages, away from its edges.
  const samples: number[] = [];
  const [a, b] = run[1] - run[0] > 3 * w ? [run[0] + w, run[1] - w] : run;
  for (let c = a; c < b; c += FRAMES_PER_SECOND / 2) samples.push(avg(c));
  const level = samples.sort((x, y) => x - y)[Math.floor(samples.length / 2)] ?? 0;
  if (level <= 0) return edge;
  // The change point: the edge with the most of the second-by-second matches above half the level on the song's
  // side and below it on the other (a sum, so one quiet beat or one loud shout can't decide it on its own).
  const step = EDGE_STEP / 5;
  const lo = Math.max(edge - w, 0);
  const hi = Math.min(edge + w, video.length);
  let best = edge;
  let bestSum = -Infinity;
  let sum = 0;
  const points: number[] = [];
  for (let c = lo; c <= hi; c += step) points.push(c);
  const x = points.map((c) => avg(c) / level - 0.5);
  // Start: the song is after the edge (sum from the edge inwards = from the far end backwards). End: before it.
  const order = dir < 0 ? points.map((_, i) => points.length - 1 - i) : points.map((_, i) => i);
  for (const i of order) {
    sum += x[i];
    if (sum > bestSum) {
      bestSum = sum;
      best = dir < 0 ? points[i] : points[i] + step;
    }
  }
  return Math.min(Math.max(best, 0), video.length);
}

/**
 * The best segments that don't overlap, in the video or in the song (a take played twice): the best first; a
 * segment is cut where it would overlap one kept, and dropped if less than 2 s is left.
 */
function withoutOverlaps(segments: Segment[]): Segment[] {
  const kept: Segment[] = [];
  for (const s of [...segments].sort((a, b) => b.score * (b.end - b.start) - a.score * (a.end - a.start))) {
    let { start, end } = s;
    for (const k of kept) {
      // Video time, and song time (shifted into this segment's video time).
      for (const [a, b] of [
        [k.start, k.end],
        [k.start + k.offset - s.offset, k.end + k.offset - s.offset],
      ]) {
        if (b <= start || a >= end) continue;
        if (a <= start) start = Math.max(start, b);
        else end = Math.min(end, a);
      }
    }
    if (end - start >= 2 * FRAMES_PER_SECOND) kept.push({ ...s, start, end });
  }
  return kept.sort((a, b) => a.start - b.start);
}

/**
 * The offset (video sample → song sample) to well under a millisecond: the raw sound of `spanS` seconds of the video
 * from `atSample`, against the song within `searchS` of the rough offset, compared with GCC-PHAT (every frequency
 * weighted the same, so a room's echo and a phone's tinny sound don't blur the peak). The rough offset back when the
 * peak is unclear.
 */
export function refineOffset(song: Float32Array, video: Float32Array, rate: number, roughSamples: number, atSample: number, spanS = 4, searchS = 0.04): number {
  const len = Math.min(Math.round(spanS * rate), video.length - atSample);
  const m = Math.round(searchS * rate);
  const from = Math.round(atSample + roughSamples) - m;
  if (len < rate || from < 0 || from + len + 2 * m > song.length) return roughSamples;
  const n = pow2(len + 2 * m);
  const xr = new Float64Array(n);
  const xi = new Float64Array(n);
  const yr = new Float64Array(n);
  const yi = new Float64Array(n);
  xr.set(video.subarray(atSample, atSample + len));
  yr.set(song.subarray(from, from + len + 2 * m));
  fft(xr, xi);
  fft(yr, yi);
  for (let k = 0; k < n; k++) {
    // song × conj(video), every frequency scaled to the same weight.
    const r = yr[k] * xr[k] + yi[k] * xi[k];
    const i = yi[k] * xr[k] - yr[k] * xi[k];
    const mag = Math.hypot(r, i) + 1e-12;
    yr[k] = r / mag;
    yi[k] = i / mag;
  }
  fft(yr, yi, true);
  let best = 0;
  let mean = 0;
  for (let k = 0; k <= 2 * m; k++) {
    mean += Math.abs(yr[k]);
    if (yr[k] > yr[best]) best = k;
  }
  mean /= 2 * m + 1;
  if (yr[best] < 4 * mean) return roughSamples; // no clear peak: keep the envelope's answer
  let at = best;
  if (best > 0 && best < 2 * m) {
    const [y0, y1, y2] = [yr[best - 1], yr[best], yr[best + 1]];
    const d = y0 - 2 * y1 + y2;
    if (d < 0) at += Math.max(Math.min((0.5 * (y0 - y2)) / d, 0.5), -0.5);
  }
  return from + at - atSample;
}

/** At least this much of the video (in seconds) must be found in the song before the footage is moved. */
export const MIN_FOUND_S = 5;

/**
 * The footage pieces for segments (ms: where they are in the video, the song `offsetMs` later), on the song's
 * timeline: cut to the song and the footage, in song order, at least half a second long.
 */
export function piecesFromSegments(segments: { startMs: number; endMs: number; offsetMs: number }[], songMs: number, footageMs: number) {
  const pieces: { atMs: number; footageMs: number; lengthMs: number }[] = [];
  for (const s of segments) {
    const startMs = Math.max(s.startMs, -s.offsetMs, 0);
    const endMs = Math.min(s.endMs, songMs - s.offsetMs, footageMs);
    const lengthMs = Math.round(endMs - startMs);
    if (lengthMs >= 500) pieces.push({ atMs: Math.round(startMs + s.offsetMs), footageMs: Math.round(startMs), lengthMs });
  }
  pieces.sort((a, b) => a.atMs - b.atMs);
  // Rounding can make neighbours touch by a millisecond: never overlap.
  for (let i = 1; i < pieces.length; i++) {
    const prevEnd = pieces[i - 1].atMs + pieces[i - 1].lengthMs;
    if (pieces[i].atMs < prevEnd) {
      const cut = prevEnd - pieces[i].atMs;
      pieces[i] = { atMs: prevEnd, footageMs: pieces[i].footageMs + cut, lengthMs: pieces[i].lengthMs - cut };
    }
  }
  return pieces.filter((p) => p.lengthMs >= 500);
}
