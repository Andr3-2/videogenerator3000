// How a clip of any shape becomes 1080 x 1920. Shared by the worker (ffmpeg) and the library (preview box).
export const CLIP_W = 1080;
export const CLIP_H = 1920;
export const CLIP_MAX_MS = 60_000; // longer clips are cut to their first minute

/** Already vertical (9:16 or taller, give or take): nothing to choose. */
export function isVertical(width: number | null, height: number | null) {
  return Boolean(width && height && height / width >= 1.7);
}

/** The part of the original that "crop to fill" keeps, as fractions of its width and height. */
export function cropBox(width: number, height: number, cropX: number) {
  const scale = Math.max(CLIP_W / width, CLIP_H / height);
  const w = Math.min(CLIP_W / scale / width, 1);
  const h = Math.min(CLIP_H / scale / height, 1);
  return { x: (1 - w) * cropX, y: (1 - h) / 2, w, h };
}

/** The ffmpeg filter that turns the original into a 1080 x 1920 frame. */
export function ffmpegFilter(fit: "crop" | "blur", cropX: number) {
  const fps = "fps=30,format=yuv420p";
  if (fit === "blur") {
    return (
      `[0:v]split[a][b];` +
      `[a]scale=${CLIP_W}:${CLIP_H}:force_original_aspect_ratio=increase,crop=${CLIP_W}:${CLIP_H},boxblur=40:2,eq=brightness=-0.06[bg];` +
      `[b]scale=${CLIP_W}:${CLIP_H}:force_original_aspect_ratio=decrease[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,${fps}[v]`
    );
  }
  const cx = Math.min(Math.max(cropX, 0), 1).toFixed(3);
  return `[0:v]scale=${CLIP_W}:${CLIP_H}:force_original_aspect_ratio=increase,crop=${CLIP_W}:${CLIP_H}:(iw-${CLIP_W})*${cx}:(ih-${CLIP_H})/2,setsar=1,${fps}[v]`;
}
