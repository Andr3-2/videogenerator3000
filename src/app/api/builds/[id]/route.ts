import { rm } from "node:fs/promises";
import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { cancelUnsentPosts } from "@/lib/posts";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Batch not found." }, { status: 404 });

// A build with all its videos, for the results wall.
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const build = await db.query.builds.findFirst({ where: eq(schema.builds.id, id) });
  if (!build) return notFound();
  const [videos, song] = await Promise.all([
    db.select().from(schema.videos).where(eq(schema.videos.buildId, id)).orderBy(asc(schema.videos.index)),
    build.songId ? db.query.songs.findFirst({ where: eq(schema.songs.id, build.songId), columns: { id: true, title: true } }) : null,
  ]);
  const styleIds = [...new Set([...build.captionStyleIds, ...videos.map((v) => v.spec.captionStyleId)])];
  const moodIds = build.moodIds;
  const [styles, moods] = await Promise.all([
    styleIds.length ? db.select({ id: schema.captionStyles.id, name: schema.captionStyles.name }).from(schema.captionStyles).where(inArray(schema.captionStyles.id, styleIds)) : [],
    moodIds.length ? db.select({ id: schema.moods.id, name: schema.moods.name }).from(schema.moods).where(inArray(schema.moods.id, moodIds)) : [],
  ]);
  const styleName = (sid: string) => styles.find((s) => s.id === sid)?.name ?? null;
  return Response.json({
    id: build.id,
    mode: build.mode,
    batchSize: build.batchSize,
    startMs: build.startMs,
    endMs: build.endMs,
    pacing: build.pacing,
    createdAt: build.createdAt,
    song: song ?? null,
    songTitle: song?.title ?? build.songTitle ?? null,
    styles: build.captionStyleIds.map((sid) => ({ id: sid, name: styleName(sid) })),
    moods,
    // The distinct parts its videos use (one, unless the batch was made over several saved parts).
    parts: [...new Map(videos.map((v) => [`${v.spec.startMs ?? build.startMs}-${v.spec.endMs ?? build.endMs}`, { name: v.spec.partName ?? null, startMs: v.spec.startMs ?? build.startMs, endMs: v.spec.endMs ?? build.endMs }])).values()],
    videos: videos.map((v) => ({
      id: v.id,
      index: v.index,
      status: v.status,
      progress: v.progress,
      error: v.error,
      hasFile: Boolean(v.filePath),
      isFavourite: v.isFavourite,
      overlayWarnings: v.overlayWarnings,
      shots: v.spec.cuts.length,
      part: { name: v.spec.partName ?? null, startMs: v.spec.startMs ?? build.startMs, endMs: v.spec.endMs ?? build.endMs },
      style: { id: v.spec.captionStyleId, name: styleName(v.spec.captionStyleId) },
    })),
  });
}

// Delete videos of a batch: ?videos=rest (everything not starred) or ?videos=all (the whole batch).
// Videos still rendering are left alone; ones waiting in line are removed and simply skipped by the worker.
export async function DELETE(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const which = new URL(request.url).searchParams.get("videos") === "all" ? "all" : "rest";
  const videos = await db.select().from(schema.videos).where(eq(schema.videos.buildId, id));
  if (!videos.length) return notFound();
  const doomed = videos.filter((v) => v.status !== "running" && (which === "all" || !v.isFavourite));
  await cancelUnsentPosts(doomed.map((v) => v.id)); // posts not sent yet go with their videos
  if (doomed.length) await db.delete(schema.videos).where(inArray(schema.videos.id, doomed.map((v) => v.id)));
  await Promise.all(doomed.filter((v) => v.filePath).map((v) => rm(safeDataPath(v.filePath!), { force: true })));
  const left = videos.length - doomed.length;
  if (!left) await db.delete(schema.builds).where(eq(schema.builds.id, id));
  return Response.json({ deleted: doomed.length, left, skippedRendering: videos.filter((v) => v.status === "running").length });
}
