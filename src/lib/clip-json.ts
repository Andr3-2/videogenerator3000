import { inArray } from "drizzle-orm";
import { db, schema } from "@/db";

type ClipRow = typeof schema.clips.$inferSelect;

/** Mood ids per clip id. */
export async function moodsOf(ids: string[]) {
  const map = new Map<string, string[]>();
  if (!ids.length) return map;
  const links = await db
    .select({ clipId: schema.clipMoods.clipId, moodId: schema.clipMoods.moodId })
    .from(schema.clipMoods)
    .where(inArray(schema.clipMoods.clipId, ids));
  for (const l of links) map.set(l.clipId, [...(map.get(l.clipId) ?? []), l.moodId]);
  return map;
}

/** What the library shows of a clip. Sources add how many clips they hold and how many are ready. */
export function clipJson(r: ClipRow, moodIds: string[], children?: ClipRow[]) {
  return {
    id: r.id,
    name: r.name,
    source: r.source,
    sourceUrl: r.sourceUrl,
    author: r.author,
    authorUrl: r.authorUrl,
    licence: r.licence,
    originalWidth: r.originalWidth,
    originalHeight: r.originalHeight,
    fit: r.fit,
    cropX: r.cropX,
    cropY: r.cropY,
    zoom: r.zoom,
    durationMs: r.durationMs,
    originalDurationMs: r.originalDurationMs,
    cutStartMs: r.cutStartMs,
    cutEndMs: r.cutEndMs,
    sourceStartMs: r.sourceStartMs,
    sourceEndMs: r.sourceEndMs,
    isSource: r.isSource || Boolean(r.pendingCut),
    parentId: r.parentId,
    clipCount: children?.length ?? 0,
    readyCount: children?.filter((c) => c.status === "done").length ?? 0,
    busyCount: children?.filter((c) => c.status === "queued" || c.status === "running").length ?? 0,
    pausedCount: children?.filter((c) => c.status === "paused").length ?? 0,
    hasOriginal: Boolean(r.originalPath), // downloaded (or imported): pausing or stopping now affects the conversion
    status: r.status,
    version: [r.status, r.cutStartMs, r.cutEndMs, r.fit, r.cropX, r.cropY, r.zoom, r.durationMs].join("-"),
    progress: r.progress,
    error: r.error,
    createdAt: r.createdAt,
    moodIds,
  };
}
export type ClipJson = ReturnType<typeof clipJson>;
