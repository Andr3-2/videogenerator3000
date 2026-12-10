// A waveform squeezed into a few bars, for small pictures (song cards).

export const BARS = 64;


/** The loudest peak in each of `bars` equal stretches, 0 to 1. */
export function barsOf(peaks: number[], bars = BARS): number[] {
  if (!peaks.length) return [];
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    const from = Math.floor((b * peaks.length) / bars);
    const to = Math.max(from + 1, Math.floor(((b + 1) * peaks.length) / bars));
    let max = 0;
    for (let i = from; i < to && i < peaks.length; i++) max = Math.max(max, peaks[i]);
    out.push(max / 255);
  }
  return out;
}
