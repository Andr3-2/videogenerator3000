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

/** Thrown when a render is stopped because its video was deleted (a cancelled batch) or paused (a paused batch). */
export class RenderCancelled extends Error {
  constructor(readonly reason: "deleted" | "paused") {
    super(reason === "paused" ? "Paused" : "Cancelled");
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
  const clips = video.spec.cuts
    .filter((c) => readyIds.has(c.clipId))
    .map((c) => ({
      src: `${APP_URL}/api/clips/${c.clipId}/file`,
      fromMs: c.fromMs,
      toMs: c.toMs,
      offsetMs: c.clipOffsetMs,
    }));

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

  const url = await serveUrl();
  const props = inputProps as unknown as Record<string, unknown>;
  const browserExecutable = process.env.REMOTION_BROWSER || null;
  const composition = await selectComposition({
    serveUrl: url,
    id: "CaptionVideo",
    inputProps: props,
    browserExecutable,
  });

  await mkdir(dirs.renders, { recursive: true });
  const finalPath = path.join(dirs.renders, `${videoId}.mp4`);
  const partPath = `${finalPath}.part.mp4`;
  // Every 2 s, check the video still exists and isn't paused: cancelling a batch deletes it, pausing one marks it.
  const { cancelSignal, cancel } = makeCancelSignal();
  let cancelled: RenderCancelled["reason"] | null = null;
  const watch = setInterval(async () => {
    const still = await db.query.videos
      .findFirst({
        where: eq(schema.videos.id, videoId),
        columns: { status: true },
      })
      .catch(() => ({ status: "running" as const }));
    const reason = !still ? "deleted" : still.status === "paused" ? "paused" : null;
    if (reason && !cancelled) {
      cancelled = reason;
      cancel();
    }
  }, 2000);
  try {
    await renderMedia({
      serveUrl: url,
      composition,
      inputProps: props,
      codec: "h264",
      crf: 20,
      audioCodec: "aac",
      outputLocation: partPath,
      browserExecutable,
      // Leave some CPU for the rest of the PC.
      concurrency: Number(process.env.RENDER_CONCURRENCY) || "50%",
      onProgress: ({ progress }) => onProgress(progress),
      cancelSignal,
    });
  } catch (err) {
    if (cancelled) {
      await rm(partPath, { force: true });
      throw new RenderCancelled(cancelled);
    }
    throw err;
  } finally {
    clearInterval(watch);
  }
  if (cancelled) {
    await rm(partPath, { force: true });
    throw new RenderCancelled(cancelled);
  }
  await rename(partPath, finalPath); // only a finished file gets the real name
  return path.relative(DATA_DIR, finalPath);
}
