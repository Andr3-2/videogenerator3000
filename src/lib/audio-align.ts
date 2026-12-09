// Line a video up with a song by its own sound: when the video's soundtrack is the song (a performance, the official
// video), the rhythm of both is the same. Each is turned into an onset envelope (how much new sound starts in each
// 10 ms, across a few frequency bands); stretches of the video are then slid along the song to where they match
// best, and the offset most of them agree on is the answer. Pure maths, tested in audio-align.test.ts; decoding the
// files is src/app/api/lyric-video/align/route.ts.

export const FRAMES_PER_SECOND = 100;
const BANDS = 6;
const WINDOW_S = 15; // each stretch of the video that's matched on its own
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

export type Alignment = {
  /** Where the video's start falls in the song, in ms (negative: the video starts before the song). */
  offsetMs: number;
  /** The share of the video's sound that agreed with it (0–1). */
  matched: number;
  /** How many stretches of the video were compared. */
  windows: number;
};

/** The offset most stretches of the video agree on, or null when there's no sound to compare. */
export function alignEnvelopes(song: Float32Array, video: Float32Array): Alignment | null {
  const w = Math.min(WINDOW_S * FRAMES_PER_SECOND, video.length, song.length);
  if (w < FRAMES_PER_SECOND * 2) return null;
  const hop = Math.max(Math.floor(w / 2), 1);
  const fits: { offset: number; score: number }[] = [];
  let windows = 0;
  for (let s = 0; s + w <= video.length; s += hop) {
    const part = video.subarray(s, s + w);
    let energy = 0;
    for (const v of part) energy += v * v;
    if (energy / w < 0.05) continue; // silence (or nearly): nothing to match
    windows++;
    const fit = bestFit(song, part);
    if (fit && fit.score > 0.2) fits.push({ offset: fit.at - s, score: fit.score });
  }
  if (!windows) return null;
  if (!fits.length) return { offsetMs: 0, matched: 0, windows };
  // The offset with the most (and best) stretches within 40 ms of it.
  let best = fits[0];
  let bestWeight = -1;
  for (const f of fits) {
    const weight = fits.filter((g) => Math.abs(g.offset - f.offset) <= AGREE_FRAMES).reduce((n, g) => n + g.score, 0);
    if (weight > bestWeight) {
      bestWeight = weight;
      best = f;
    }
  }
  const agree = fits.filter((g) => Math.abs(g.offset - best.offset) <= AGREE_FRAMES).map((g) => g.offset).sort((a, b) => a - b);
  const median = agree[Math.floor(agree.length / 2)];
  return { offsetMs: Math.round((median / FRAMES_PER_SECOND) * 1000), matched: agree.length / windows, windows };
}

/** At least this share of the video's sound must agree before the footage is moved. */
export const MIN_MATCHED = 0.3;

/** The footage placed by an alignment: one piece where the video and the song overlap, or null if they hardly do. */
export function pieceFromOffset(offsetMs: number, songMs: number, footageMs: number) {
  const atMs = Math.max(offsetMs, 0);
  const footageStart = Math.max(-offsetMs, 0);
  const lengthMs = Math.min(songMs - atMs, footageMs - footageStart);
  return lengthMs >= 500 ? { atMs, footageMs: footageStart, lengthMs } : null;
}
