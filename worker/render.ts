// Renders one video to MP4 with Remotion, using the same composition as the browser preview.
import path from "node:path";
import { mkdir, rename, rm } from "node:fs/promises";
import { bundle } from "@remotion/bundler";
import { makeCancelSignal, renderMedia, selectComposition } from "@remotion/renderer";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { db, schema } from "../src/db";
import { withDefaults } from "../src/lib/caption-settings";
import { FALLBACK_FONT, fontInfo } from "../src/lib/fonts";
import { DATA_DIR, dirs } from "../src/lib/storage";
import type { CaptionVideoProps } from "../src/remotion/caption-video";
import { ffmpegFilter, pieceFilter } from "../src/lib/clip-framing";
import { backgroundShots, type LyricPiece } from "../src/lib/lyric-video";
import { backgroundFile } from "../src/lib/lyric-video-files";
import { h264Args, remotionEncoding } from "../src/lib/video-encoder";
import { ClipStopped, run, runSeeking } from "./clips";
import { withEncoder } from "./encoder";
import { stopReason } from "../src/lib/download-control";

// The worker reaches the web app over the Docker network for audio and fonts.
const APP_URL = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ROOT = process.cwd(); // the worker runs from the project folder

let bundled: Promise<string> | null = null;

/** Bundle the composition once per worker start; every render reuses it. */
function serveUrl() {
  bundled ??= bundle({
    entryPoint: path.join(ROOT, "src/remotion/index.ts"),
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        alias: {
          ...(config.resolve?.alias ?? {}),
          "@": path.join(ROOT, "src"),
        },
      },
    }),
  }).catch((err) => {
    bundled = null; // try again on the next job
    throw err;
  });
  return bundled;
}

/**
 * Thrown when a render is stopped because its video was deleted (a cancelled batch), paused (a paused batch) or
 * stopped from its page (marked failed).
 */
export class RenderCancelled extends Error {
  constructor(readonly reason: "deleted" | "paused" | "stopped") {
    super(reason === "paused" ? "Paused" : reason === "stopped" ? "Stopped" : "Cancelled");
  }
}

export async function renderVideo(videoId: string, onProgress: (p: number) => void) {
  const video = await db.query.videos.findFirst({
    where: eq(schema.videos.id, videoId),
  });
  if (!video) throw new Error("The video no longer exists.");
  const build = await db.query.builds.findFirst({
    where: eq(schema.builds.id, video.buildId),
  });
  if (!build) throw new Error("The build no longer exists.");
  if (!build.songId) throw new Error("The song was deleted, so this video can't be rendered again.");
  const songId = build.songId;
  // A batch over several parts stores each video's own part in its spec.
  const startMs = video.spec.startMs ?? build.startMs;
  const endMs = video.spec.endMs ?? build.endMs;
  const style = await db.query.captionStyles.findFirst({
    where: eq(schema.captionStyles.id, video.spec.captionStyleId),
  });
  if (!style) throw new Error("The caption style was deleted.");
  const fontRow = style.fontId
    ? await db.query.fonts.findFirst({
        where: eq(schema.fonts.id, style.fontId),
      })
    : null;
  const font = fontRow ? fontInfo(fontRow) : FALLBACK_FONT;

  const songWords = await db
    .select()
    .from(schema.songWords)
    .where(and(eq(schema.songWords.songId, songId), gte(schema.songWords.startMs, startMs), lt(schema.songWords.startMs, endMs)))
    .orderBy(asc(schema.songWords.lineIndex), asc(schema.songWords.wordIndex));

  // Footage: the planned shots whose clips still exist (a deleted clip leaves the background showing).
  const clipIds = [...new Set(video.spec.cuts.map((c) => c.clipId))];
  const ready = clipIds.length
    ? await db
        .select({ id: schema.clips.id })
        .from(schema.clips)
        .where(and(inArray(schema.clips.id, clipIds), eq(schema.clips.status, "done")))
    : [];
  const readyIds = new Set(ready.map((r) => r.id));
  let clips = video.spec.cuts
    .filter((c) => readyIds.has(c.clipId))
    .map((c) => ({
      src: `${APP_URL}/api/clips/${c.clipId}/file`,
      fromMs: c.fromMs,
      toMs: c.toMs,
      offsetMs: c.clipOffsetMs,
    }));
  // A lyric video: pieces of a library video, joined back to back into one vertical background first (below), each
  // shown at its place in the video. Older lyric videos have one piece: the footage from fromMs.
  const background = video.spec.background;
  const pieces = background ? (background.pieces ?? [{ atMs: 0, footageMs: background.fromMs, lengthMs: video.spec.durationMs }]) : [];
  if (background) clips = backgroundShots(pieces).map((s) => ({ src: `${APP_URL}/api/videos/${videoId}/background`, ...s }));

  const inputProps: CaptionVideoProps = {
    words: songWords.map((w) => ({
      text: w.text,
      lineIndex: w.lineIndex,
      isEmphasis: w.isEmphasis,
      startMs: w.startMs - startMs,
      endMs: Math.min(w.endMs, endMs) - startMs,
    })),
    style: withDefaults(style.settings),
    font: { ...font, url: font.url ? `${APP_URL}${font.url}` : null },
    audioSrc: `${APP_URL}/api/songs/${songId}/audio`,
    audioStartMs: startMs,
    background: "dark",
    durationMs: video.spec.durationMs,
    clips,
  };

  await mkdir(dirs.renders, { recursive: true });
  const finalPath = path.join(dirs.renders, `${videoId}.mp4`);
  const partPath = `${finalPath}.part.mp4`;
  const bgPath = backgroundFile(videoId);
  // Every 2 s, check the video still exists and isn't paused or stopped: cancelling a batch deletes it, pausing one
  // marks it, and Stop on the video's page marks it failed.
  const { cancelSignal, cancel } = makeCancelSignal();
  const bgStop = new AbortController();
  let cancelled: RenderCancelled["reason"] | null = null;
  const watch = setInterval(async () => {
    const still = await db.query.videos
      .findFirst({
        where: eq(schema.videos.id, videoId),
        columns: { status: true },
      })
      .catch(() => ({ status: "running" as const }));
    const reason = stopReason(still);
    if (reason && !cancelled) {
      cancelled = reason;
      cancel();
      bgStop.abort();
    }
  }, 2000);
  // With a background to make, that's the first 30% of the progress.
  const share = background ? 0.3 : 0;
  try {
    if (background) await makeBackground(background.sourceId, pieces, bgPath, (p) => onProgress(p * share), bgStop.signal);
    return await renderWith(inputProps, finalPath, partPath, (p) => onProgress(share + p * (1 - share)), cancelSignal, () => cancelled);
  } catch (err) {
    if (cancelled || err instanceof ClipStopped) {
      await rm(partPath, { force: true });
      throw new RenderCancelled(cancelled ?? "deleted");
    }
    throw err;
  } finally {
    clearInterval(watch);
    await rm(bgPath, { force: true });
    await rm(`${bgPath}.part.mp4`, { force: true });
  }
}

/**
 * The lyric video's background: its pieces of the library video back to back, each framed like the video (crop or
 * blur), 1080 x 1920. One piece uses runSeeking, which falls back to decoding from the start when a file can't jump.
 */
async function makeBackground(sourceId: string, pieces: LyricPiece[], out: string, onProgress: (p: number) => void, signal: AbortSignal) {
  const source = await db.query.clips.findFirst({ where: eq(schema.clips.id, sourceId) });
  if (!source?.originalPath) throw new Error("The background video was deleted from the library.");
  const original = path.join(DATA_DIR, source.originalPath);
  const totalMs = pieces.reduce((s, p) => s + p.lengthMs, 0);
  const progress = (line: string) => {
    const m = line.match(/^out_time_us=(\d+)/);
    if (m) onProgress(Math.min(Number(m[1]) / 1000 / totalMs, 1));
  };
  // On the CPU even with the card: decoding the original and framing it take the time here, so NVENC isn't faster,
  // and its files are bigger (measured, src/lib/video-encoder.ts).
  const encode = ["-an", ...h264Args("cpu", 20), "-g", "30", "-movflags", "+faststart", `${out}.part.mp4`];
  if (pieces.length === 1) {
    const [p] = pieces;
    await runSeeking(
      ["-y", "-v", "error", "-progress", "pipe:1", "-nostats", "-i", original, "-t", String(p.lengthMs / 1000), "-filter_complex", ffmpegFilter(source), "-map", "[v]", ...encode],
      original,
      p.footageMs / 1000,
      progress,
      signal,
    );
  } else {
    const inputs = pieces.flatMap((p) => ["-ss", String(p.footageMs / 1000), "-t", String(p.lengthMs / 1000), "-i", original]);
    const filter = [...pieces.map((_, i) => pieceFilter(source, i)), `${pieces.map((_, i) => `[v${i}]`).join("")}concat=n=${pieces.length}:v=1:a=0[v]`].join(";");
    await run("ffmpeg", ["-y", "-v", "error", "-progress", "pipe:1", "-nostats", ...inputs, "-filter_complex", filter, "-map", "[v]", ...encode], progress, undefined, signal);
  }
  await rename(`${out}.part.mp4`, out);
}

async function renderWith(
  inputProps: CaptionVideoProps,
  finalPath: string,
  partPath: string,
  onProgress: (p: number) => void,
  cancelSignal: ReturnType<typeof makeCancelSignal>["cancelSignal"],
  cancelledBy: () => RenderCancelled["reason"] | null,
) {
  const url = await serveUrl();
  const props = inputProps as unknown as Record<string, unknown>;
  const browserExecutable = process.env.REMOTION_BROWSER || null;
  const composition = await selectComposition({
    serveUrl: url,
    id: "CaptionVideo",
    inputProps: props,
    browserExecutable,
  });

  // On the NVIDIA card when there is one (src/lib/video-encoder.ts): the CPU is then left to draw the frames.
  await withEncoder(
    (encoder) =>
      renderMedia({
        serveUrl: url,
        composition,
        inputProps: props,
        codec: "h264",
        ...remotionEncoding(encoder, 20),
        audioCodec: "aac",
        outputLocation: partPath,
        browserExecutable,
        // Leave some CPU for the rest of the PC.
        concurrency: Number(process.env.RENDER_CONCURRENCY) || "50%",
        onProgress: ({ progress }) => onProgress(progress),
        cancelSignal,
      }),
    (err) => err instanceof ClipStopped || cancelledBy() !== null,
  );
  // Stopped (deleted or paused) after the last frame: the caller throws RenderCancelled.
  if (cancelledBy()) throw new ClipStopped();
  await rename(partPath, finalPath); // only a finished file gets the real name
  return path.relative(DATA_DIR, finalPath);
}
