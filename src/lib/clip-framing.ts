// How a clip of any shape becomes 1080 x 1920. Shared by the worker (ffmpeg) and the library (preview and crop box),
// so what you see while choosing is what the conversion makes.
export const CLIP_W = 1080;
export const CLIP_H = 1920;
export const CLIP_MAX_MS = 60_000; // longer clips are cut to their first minute
export const CLIP_MIN_MS = 500;
export const MAX_ZOOM = 3;

/**
 * - fit "crop": fill the frame with a 9:16 piece of the original. `zoom` 1 is the biggest such piece (it touches
 *   two edges); higher zooms take a smaller piece, closer in. `cropX` / `cropY` place it: 0 = left / top edge,
 *   1 = right / bottom edge.
 * - fit "blur": the whole shot, with a blurred copy filling the rest.
 */
export type Framing = { fit: "crop" | "blur"; cropX: number; cropY: number; zoom: number };
export const DEFAULT_FRAMING: Framing = { fit: "crop", cropX: 0.5, cropY: 0.5, zoom: 1 };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Already vertical (9:16 or taller, give or take): no blurred edges needed. */
export function isVertical(width: number | null, height: number | null) {
  return Boolean(width && height && height / width >= 1.7);
}

/** The part of the original that "crop" keeps, as fractions of its width and height. */
export function cropBox(width: number, height: number, f: Pick<Framing, "cropX" | "cropY" | "zoom">) {
  const scale = Math.max(CLIP_W / width, CLIP_H / height) * clamp(f.zoom, 1, MAX_ZOOM);
  const w = Math.min(CLIP_W / scale / width, 1);
  const h = Math.min(CLIP_H / scale / height, 1);
  return { x: (1 - w) * clamp(f.cropX, 0, 1), y: (1 - h) * clamp(f.cropY, 0, 1), w, h };
}

/** The ffmpeg filter that turns the original into a 1080 x 1920 frame (the same box as cropBox, in pixels). */
export function ffmpegFilter(f: Framing) {
  const fps = "fps=30,format=yuv420p";
  if (f.fit === "blur") {
    return (
      `[0:v]split[a][b];` +
      `[a]scale=${CLIP_W}:${CLIP_H}:force_original_aspect_ratio=increase,crop=${CLIP_W}:${CLIP_H},boxblur=40:2,eq=brightness=-0.06[bg];` +
      `[b]scale=${CLIP_W}:${CLIP_H}:force_original_aspect_ratio=decrease[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,${fps}[v]`
    );
  }
  const z = clamp(f.zoom, 1, MAX_ZOOM).toFixed(3);
  const cx = clamp(f.cropX, 0, 1).toFixed(3);
  const cy = clamp(f.cropY, 0, 1).toFixed(3);
  // Box size in source pixels: the 9:16 frame divided by the scale that makes it fill, times the zoom.
  const s = `(max(${CLIP_W}/iw\\,${CLIP_H}/ih)*${z})`;
  return (
    `[0:v]crop=w='min(iw\\,${CLIP_W}/${s})':h='min(ih\\,${CLIP_H}/${s})':x='(iw-ow)*${cx}':y='(ih-oh)*${cy}',` + `scale=${CLIP_W}:${CLIP_H},setsar=1,${fps}[v]`
  );
}

/** ffmpegFilter for input `i` of several, ending in `[v<i>]` (a lyric video's pieces, joined after). */
export function pieceFilter(f: Framing, i: number) {
  return ffmpegFilter(f).replace(/\[(0:v|a|b|bg|fg|v)\]/g, (_, label: string) => (label === "0:v" ? `[${i}:v]` : `[${label}${i}]`));
}

/** A clip's start and end within its original, defaulting to the whole original (at most CLIP_MAX_MS). */
export function trimOf(clip: { cutStartMs: number | null; cutEndMs: number | null; originalDurationMs: number | null; durationMs?: number | null }) {
  const length = clip.originalDurationMs ?? clip.durationMs ?? CLIP_MAX_MS;
  const start = clip.cutStartMs ?? 0;
  const end = clip.cutEndMs ?? Math.min(length, start + CLIP_MAX_MS);
  return { start, end, length };
}
