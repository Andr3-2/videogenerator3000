// Cutting a clip into pieces: the clip becomes a source, and each piece a clip of its own that shares the original.
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { CLIP_MAX_MS, CLIP_MIN_MS } from "@/lib/clip-framing";
import { pieces } from "@/lib/cut-pieces";
import { addClipMoods } from "@/lib/moods";
import { enqueueClip } from "@/lib/queue";
import { formatMs } from "@/lib/utils";

type ClipRow = typeof schema.clips.$inferSelect;
const short = (ms: number) => formatMs(ms).split(".")[0];

/**
 * Make one clip per piece of [startMs, endMs) and turn `source` into a source. Returns the new clips' ids.
 * `pieceMs` null makes a single clip of exactly that part (0.5 to 60 s).
 */
export async function cutIntoClips(source: ClipRow, startMs: number, endMs: number, pieceMs: number | null) {
  const end = source.originalDurationMs ? Math.min(endMs, source.originalDurationMs) : endMs;
  const parts: [number, number][] =
    pieceMs === null ? (end - startMs >= CLIP_MIN_MS && end - startMs <= CLIP_MAX_MS ? [[startMs, end]] : []) : pieces(startMs, end, pieceMs);
  if (!parts.length) return { ids: [] as string[], skipped: 0 };
  const moods = await db.select({ moodId: schema.clipMoods.moodId }).from(schema.clipMoods).where(eq(schema.clipMoods.clipId, source.id));
  await db.update(schema.clips).set({ isSource: true, pendingCut: null }).where(eq(schema.clips.id, source.id));

  const base = source.name ?? "Clip";
  const ids: string[] = [];
  for (const [from, to] of parts) {
    const [row] = await db
      .insert(schema.clips)
      .values({
        parentId: source.id,
        name: `${base} (${short(from)}–${short(to)})`,
        source: source.source,
        // Unique per source, so cutting the same part twice doesn't make it twice.
        sourceId: `${source.sourceId ?? source.id}#${from}-${to}`,
        sourceUrl: source.sourceUrl,
        downloadUrl: source.downloadUrl,
        author: source.author,
        authorUrl: source.authorUrl,
        sourceStartMs: source.sourceStartMs,
        sourceEndMs: source.sourceEndMs,
        licence: source.licence,
        originalPath: source.originalPath,
        originalDurationMs: source.originalDurationMs,
        originalWidth: source.originalWidth,
        originalHeight: source.originalHeight,
        cutStartMs: from,
        cutEndMs: to,
        fit: source.fit,
        cropX: source.cropX,
        cropY: source.cropY,
        zoom: source.zoom,
        status: "queued",
      })
      .onConflictDoNothing()
      .returning({ id: schema.clips.id });
    if (!row) continue;
    await addClipMoods(
      row.id,
      moods.map((m) => m.moodId),
    );
    await enqueueClip({ clipId: row.id });
    ids.push(row.id);
  }
  return { ids, skipped: parts.length - ids.length };
}
