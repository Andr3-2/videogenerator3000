import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { addClipMoods } from "@/lib/moods";
import { enqueueClip } from "@/lib/queue";
import { formatMs } from "@/lib/utils";

const short = (ms: number) => formatMs(ms).split(".")[0];
/** A part at the end of a name, e.g. " (0:24–0:34)" (a trimmed import gets one): the source's name doesn't keep it. */
const PART = /\s*\(\d+:\d{2}–\d+:\d{2}\)$/;

/**
 * Imported videos (uploads and the watched folder) are sources now: a page keeping the whole video, holding the clips
 * cut from it. Videos imported before that were single clips. Each one, once, becomes a source that holds that clip
 * as its first clip: the clip keeps its id, file and part (so videos and recipes using it are unaffected), and the
 * new source takes over the import's identity (so the watched folder doesn't import the file again).
 * Runs when the worker starts; finds nothing to do once everything is converted.
 */
export async function convertImportsToSources() {
  const old = await db
    .select()
    .from(schema.clips)
    .where(
      and(
        inArray(schema.clips.source, ["upload", "watched"]),
        eq(schema.clips.isSource, false),
        isNull(schema.clips.parentId),
        eq(schema.clips.status, "done"),
        isNotNull(schema.clips.originalPath),
      ),
    );
  let converted = 0;
  for (const clip of old) {
    try {
      converted += (await convertOne(clip)) ? 1 : 0;
    } catch (err) {
      // One clip that can't be converted (e.g. its new name clashes) stays a single clip; the others go on.
      console.error(`[clips] couldn't turn ${clip.name ?? clip.id} into a source: ${err instanceof Error ? err.message : err}`);
    }
  }
  return converted;
}

/** Turn one old import into a source holding it. */
async function convertOne(clip: typeof schema.clips.$inferSelect) {
  const from = clip.cutStartMs ?? 0;
  const to = clip.cutEndMs ?? from + (clip.durationMs ?? 0);
  const sourceId = clip.sourceId ?? clip.id;
  const base = (clip.name ?? "Video").replace(PART, "") || "Video";
  await db.transaction(async (tx) => {
    // The clip first gives up the import's identity (unique per source), then the source takes it.
    await tx
      .update(schema.clips)
      .set({ sourceId: `${sourceId}#${from}-${to}`, cutStartMs: from, cutEndMs: to, name: `${base} (${short(from)}–${short(to)})` })
      .where(eq(schema.clips.id, clip.id));
    const [source] = await tx
      .insert(schema.clips)
      .values({
        source: clip.source,
        sourceId,
        name: base,
        isSource: true,
        originalPath: clip.originalPath,
        originalDurationMs: clip.originalDurationMs,
        originalWidth: clip.originalWidth,
        originalHeight: clip.originalHeight,
        fit: clip.fit,
        cropX: clip.cropX,
        cropY: clip.cropY,
        zoom: clip.zoom,
        status: "queued", // the worker makes its thumbnail
        createdAt: clip.createdAt, // keeps its place in the Library
      })
      .returning({ id: schema.clips.id });
    await tx.update(schema.clips).set({ parentId: source.id }).where(eq(schema.clips.id, clip.id));
    clip.parentId = source.id;
  });
  const moods = await db.select({ moodId: schema.clipMoods.moodId }).from(schema.clipMoods).where(eq(schema.clipMoods.clipId, clip.id));
  await addClipMoods(
    clip.parentId!,
    moods.map((m) => m.moodId),
  ); // clips cut later get them too
  await enqueueClip({ clipId: clip.parentId! });
  return true;
}
