// A lyric video: one video from the library as the whole background, a song from a chosen point, captions in one
// style. The footage starts at a chosen point too, and the video ends when either the song or the footage runs out.
// Built by POST /api/builds/lyric; the worker turns that stretch of the footage into a vertical background first
// (worker/render.ts).
import { z } from "zod";

export const LYRIC_MIN_MS = 3_000;
/** Long songs are fine; this only keeps a render from running for hours by mistake. */
export const LYRIC_MAX_MS = 15 * 60_000;

export const LyricVideoInput = z.object({
  sourceId: z.uuid(),
  songId: z.uuid(),
  /** Where in the footage the video starts. */
  footageStartMs: z.number().int().min(0),
  /** Where in the song the video starts. */
  songStartMs: z.number().int().min(0),
  captionStyleId: z.uuid(),
});
export type LyricVideoInput = z.infer<typeof LyricVideoInput>;

export type LyricLength = { ok: true; songStartMs: number; songEndMs: number; durationMs: number; endsWith: "song" | "footage" } | { ok: false; error: string };

/** How long the lyric video is: from both start points until the song or the footage ends, whichever comes first. */
export function lyricLength(a: { songMs: number; songStartMs: number; footageMs: number; footageStartMs: number }): LyricLength {
  if (a.songStartMs >= a.songMs) return { ok: false, error: "The song start is after the end of the song." };
  if (a.footageStartMs >= a.footageMs) return { ok: false, error: "The footage start is after the end of the video." };
  const songLeft = a.songMs - a.songStartMs;
  const footageLeft = a.footageMs - a.footageStartMs;
  const durationMs = Math.min(songLeft, footageLeft, LYRIC_MAX_MS);
  if (durationMs < LYRIC_MIN_MS) return { ok: false, error: "That leaves less than 3 seconds: start earlier in the song or the footage." };
  return { ok: true, songStartMs: a.songStartMs, songEndMs: a.songStartMs + durationMs, durationMs, endsWith: footageLeft < songLeft ? "footage" : "song" };
}
