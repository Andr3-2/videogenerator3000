/** Most clips one cut makes. */
export const MAX_PIECES = 200;
/** Longest part of a YouTube video to download for cutting. */
export const MAX_SOURCE_MS = 15 * 60 * 1000;

/** Smallest piece worth keeping when a part doesn't divide evenly. */
export const MIN_PIECE_MS = 3000;

/** Split [start, end) into pieces of `pieceMs`; a leftover of at least 3 s becomes a shorter last piece. */
export function pieces(startMs: number, endMs: number, pieceMs: number): [number, number][] {
  const out: [number, number][] = [];
  for (let from = startMs; from < endMs && out.length < MAX_PIECES; from += pieceMs) {
    const to = Math.min(from + pieceMs, endMs);
    if (to - from >= Math.min(MIN_PIECE_MS, pieceMs)) out.push([from, to]);
  }
  return out;
}
