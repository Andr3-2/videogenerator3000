// A lyric video: one video from the library behind a stretch of a song (the whole song by default), with its lyrics
// in one caption style. The footage is laid on the song as pieces, edited on a timeline (src/components/make/
// lyric-timeline.tsx): each piece plays the footage from a point of its own, so the footage can be cut, moved and kept
// in time with the singing. Between pieces the plain background shows.
// Built by POST /api/builds/lyric; the worker joins the pieces into one vertical background first (worker/render.ts).
import { z } from "zod";

export const LYRIC_MIN_MS = 3_000;
/** Long songs are fine; this only keeps a render from running for hours by mistake. */
export const LYRIC_MAX_MS = 15 * 60_000;
/** The shortest piece of footage (shorter ones are hard to grab and flash by). */
export const PIECE_MIN_MS = 500;
export const MAX_PIECES = 200;

/** A piece of footage on the song: from `atMs` in the song, for `lengthMs`, playing the footage from `footageMs`. */
export type LyricPiece = { atMs: number; footageMs: number; lengthMs: number };

const Piece = z.object({ atMs: z.number().int().min(0), footageMs: z.number().int().min(0), lengthMs: z.number().int().min(PIECE_MIN_MS) });

export const LyricVideoInput = z.object({
  sourceId: z.uuid(),
  songId: z.uuid(),
  captionStyleId: z.uuid(),
  /** The stretch of the song the video covers. */
  songStartMs: z.number().int().min(0),
  songEndMs: z.number().int().min(1),
  /** The footage on the song, in song time. */
  pieces: z.array(Piece).min(1).max(MAX_PIECES),
});
export type LyricVideoInput = z.infer<typeof LyricVideoInput>;

const end = (p: LyricPiece) => p.atMs + p.lengthMs;
const byStart = (pieces: LyricPiece[]) => [...pieces].sort((a, b) => a.atMs - b.atMs);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The stretch of the song: an error, or how long the video is. */
export function lyricRange(songMs: number, startMs: number, endMs: number): { ok: true; durationMs: number } | { ok: false; error: string } {
  if (startMs >= songMs) return { ok: false, error: "The video starts after the song ends." };
  if (endMs > songMs + 50) return { ok: false, error: "The video ends after the song does." };
  const durationMs = Math.min(endMs, songMs) - startMs;
  if (durationMs < LYRIC_MIN_MS) return { ok: false, error: "The video must be at least 3 seconds long." };
  if (durationMs > LYRIC_MAX_MS) return { ok: false, error: "The video can be at most 15 minutes long." };
  return { ok: true, durationMs };
}

/** What's wrong with the pieces, or null: they must not overlap and must stay inside the song and the footage. */
export function checkPieces(pieces: LyricPiece[], songMs: number, footageMs: number): string | null {
  const sorted = byStart(pieces);
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    if (p.lengthMs < PIECE_MIN_MS) return "A piece of footage is shorter than half a second.";
    if (end(p) > songMs + 50) return "A piece of footage runs past the end of the song.";
    if (p.footageMs + p.lengthMs > footageMs + 50) return "A piece plays past the end of the footage.";
    if (i > 0 && p.atMs < end(sorted[i - 1])) return "Two pieces of footage overlap.";
  }
  return null;
}

/**
 * The pieces inside the video's stretch of the song, in video time (0 = the video's start), cut at its edges.
 * Pieces left shorter than a tenth of a second are dropped (they would be a frame or two).
 */
export function piecesForVideo(pieces: LyricPiece[], startMs: number, endMs: number): LyricPiece[] {
  const out: LyricPiece[] = [];
  for (const p of byStart(pieces)) {
    const from = Math.max(p.atMs, startMs);
    const to = Math.min(end(p), endMs);
    if (to - from < 100) continue;
    out.push({ atMs: from - startMs, footageMs: p.footageMs + (from - p.atMs), lengthMs: to - from });
  }
  return out;
}

/**
 * The stretch of the song the video covers: from the first piece of footage to the end of the last, so the render
 * leaves out the parts of the song with no footage before and after it. Null with no footage.
 */
export function footageSpan(pieces: LyricPiece[]): { startMs: number; endMs: number } | null {
  if (!pieces.length) return null;
  return { startMs: Math.min(...pieces.map((p) => p.atMs)), endMs: Math.max(...pieces.map(end)) };
}

/** Where each piece sits in the background the worker makes, which is the pieces back to back. */
export function backgroundShots(videoPieces: LyricPiece[]): { fromMs: number; toMs: number; offsetMs: number }[] {
  let offset = 0;
  return videoPieces.map((p) => {
    const shot = { fromMs: p.atMs, toMs: end(p), offsetMs: offset };
    offset += p.lengthMs;
    return shot;
  });
}

// ---------- Editing on the timeline (song time) ----------

/** To start with: the footage from its start under the song from its start, as long as both last. */
export function defaultPieces(songMs: number, footageMs: number): LyricPiece[] {
  const lengthMs = Math.min(songMs, footageMs);
  return lengthMs >= PIECE_MIN_MS ? [{ atMs: 0, footageMs: 0, lengthMs }] : [];
}

/** The footage time that plays at `songMs`, or null in a gap. */
export function footageAt(pieces: LyricPiece[], songMs: number): number | null {
  const p = pieces.find((x) => songMs >= x.atMs && songMs < end(x));
  return p ? p.footageMs + (songMs - p.atMs) : null;
}

/** The room a piece has: from the end of the one before to the start of the one after (or the song's edges). */
function room(pieces: LyricPiece[], i: number, songMs: number) {
  const others = pieces.filter((_, j) => j !== i);
  const p = pieces[i];
  const before = others.filter((o) => o.atMs < p.atMs).reduce((m, o) => Math.max(m, end(o)), 0);
  const after = others.filter((o) => o.atMs >= p.atMs).reduce((m, o) => Math.min(m, o.atMs), songMs);
  return { before, after };
}

const replace = (pieces: LyricPiece[], i: number, p: LyricPiece) => byStart(pieces.map((x, j) => (j === i ? p : x)));
const round = (p: LyricPiece): LyricPiece => ({ atMs: Math.round(p.atMs), footageMs: Math.round(p.footageMs), lengthMs: Math.round(p.lengthMs) });

/** Move a piece along the song, footage and all (it plays the same footage, earlier or later in the song). */
export function movePiece(pieces: LyricPiece[], i: number, atMs: number, songMs: number): LyricPiece[] {
  const p = pieces[i];
  const { before, after } = room(pieces, i, songMs);
  return replace(pieces, i, round({ ...p, atMs: clamp(atMs, before, after - p.lengthMs) }));
}

/** Drag a piece's start: the footage under the rest of it stays where it is in the song (so it stays in time). */
export function trimStart(pieces: LyricPiece[], i: number, atMs: number, songMs: number): LyricPiece[] {
  const p = pieces[i];
  const { before } = room(pieces, i, songMs);
  const at = clamp(atMs, Math.max(before, p.atMs - p.footageMs), end(p) - PIECE_MIN_MS);
  return replace(pieces, i, round({ atMs: at, footageMs: p.footageMs + (at - p.atMs), lengthMs: end(p) - at }));
}

/** Drag a piece's end: longer up to the next piece, the song's end or the footage's end; never under the minimum. */
export function trimEnd(pieces: LyricPiece[], i: number, endMs: number, songMs: number, footageMs: number): LyricPiece[] {
  const p = pieces[i];
  const { after } = room(pieces, i, songMs);
  const to = clamp(endMs, p.atMs + PIECE_MIN_MS, Math.min(after, p.atMs + footageMs - p.footageMs));
  return replace(pieces, i, round({ ...p, lengthMs: to - p.atMs }));
}

/** Change which footage a piece plays, without moving it in the song. */
export function slipPiece(pieces: LyricPiece[], i: number, footageStartMs: number, footageMs: number): LyricPiece[] {
  const p = pieces[i];
  return replace(pieces, i, round({ ...p, footageMs: clamp(footageStartMs, 0, Math.max(footageMs - p.lengthMs, 0)) }));
}

/** Cut a piece in two at `atMs` (song time); both halves keep playing the same footage. Unchanged if a half would be too short. */
export function splitPiece(pieces: LyricPiece[], i: number, atMs: number): LyricPiece[] {
  const p = pieces[i];
  if (atMs - p.atMs < PIECE_MIN_MS || end(p) - atMs < PIECE_MIN_MS) return pieces;
  const first = { ...p, lengthMs: atMs - p.atMs };
  const second = { atMs, footageMs: p.footageMs + (atMs - p.atMs), lengthMs: end(p) - atMs };
  return byStart([...pieces.filter((_, j) => j !== i), round(first), round(second)]);
}

export function removePiece(pieces: LyricPiece[], i: number): LyricPiece[] {
  return pieces.filter((_, j) => j !== i);
}

/**
 * Fill the gap at `atMs` with footage: in time with the piece before it (the footage carries on as if never cut), or
 * else the piece after it, or else the same time in the footage as in the song. Null when there's no room.
 */
export function addPieceAt(pieces: LyricPiece[], atMs: number, songMs: number, footageMs: number): { pieces: LyricPiece[]; index: number } | null {
  if (footageAt(pieces, atMs) !== null) return null;
  const sorted = byStart(pieces);
  const prev = [...sorted].reverse().find((p) => end(p) <= atMs);
  const next = sorted.find((p) => p.atMs > atMs);
  const gapEnd = next ? next.atMs : songMs;
  const offset = prev ? prev.footageMs - prev.atMs : next ? next.footageMs - next.atMs : 0;
  let start = atMs;
  // Start where the gap starts if that's close (within 2 s), so a click near a cut fills the gap.
  if (prev && atMs - end(prev) < 2000) start = end(prev);
  if (!prev && atMs < 2000) start = 0;
  const footStart = clamp(start + offset, 0, Math.max(footageMs - PIECE_MIN_MS, 0));
  const lengthMs = Math.min(gapEnd - start, footageMs - footStart);
  if (lengthMs < PIECE_MIN_MS) return null;
  const piece = round({ atMs: start, footageMs: footStart, lengthMs });
  const out = byStart([...pieces, piece]);
  return { pieces: out, index: out.indexOf(piece) };
}

/** Which piece is at `atMs`, or -1. */
export function pieceIndexAt(pieces: LyricPiece[], atMs: number): number {
  return pieces.findIndex((p) => atMs >= p.atMs && atMs < end(p));
}

/** Snap `ms` to the nearest of `targets` within `withinMs`. */
export function snapTo(ms: number, targets: number[], withinMs: number): number {
  let best = ms;
  let dist = withinMs;
  for (const t of targets) {
    const d = Math.abs(t - ms);
    if (d <= dist) {
      dist = d;
      best = t;
    }
  }
  return best;
}
