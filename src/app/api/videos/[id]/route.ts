import { rm } from "node:fs/promises";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { cancelUnsentPosts } from "@/lib/posts";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Video not found." }, { status: 404 });

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const video = await db.query.videos.findFirst({ where: eq(schema.videos.id, id) });
  if (!video) return notFound();
  const build = await db.query.builds.findFirst({ where: eq(schema.builds.id, video.buildId) });
  if (!build) return notFound();
  const [song, style] = await Promise.all([
    build.songId ? db.query.songs.findFirst({ where: eq(schema.songs.id, build.songId), columns: { id: true, title: true } }) : null,
    db.query.captionStyles.findFirst({ where: eq(schema.captionStyles.id, video.spec.captionStyleId), columns: { id: true, name: true } }),
  ]);
  // Neighbours for the ← / → arrows: the batch in order, or the song's videos from oldest to newest.
  const siblings =
    build.mode === "batch"
      ? await db.select({ id: schema.videos.id }).from(schema.videos).where(eq(schema.videos.buildId, build.id)).orderBy(asc(schema.videos.index))
      : build.songId
        ? await db
            .select({ id: schema.videos.id })
            .from(schema.videos)
            .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
            .where(eq(schema.builds.songId, build.songId))
            .orderBy(asc(schema.videos.createdAt), asc(schema.videos.index))
        : [{ id: video.id }];
  const at = siblings.findIndex((v) => v.id === video.id);
  return Response.json({
    id: video.id,
    prevId: at > 0 ? siblings[at - 1].id : null,
    nextId: at >= 0 && at < siblings.length - 1 ? siblings[at + 1].id : null,
    position: at + 1,
    count: siblings.length,
    status: video.status,
    progress: video.progress,
    error: video.error,
    hasFile: Boolean(video.filePath),
    overlayWarnings: video.overlayWarnings,
    createdAt: video.createdAt,
    startMs: video.spec.startMs ?? build.startMs,
    endMs: video.spec.endMs ?? build.endMs,
    partName: video.spec.partName ?? null,
    singleMode: build.singleMode,
    buildId: build.id,
    mode: build.mode,
    index: video.index,
    batchSize: build.batchSize,
    isFavourite: video.isFavourite,
    song: song ?? null, // null when the song was deleted and this video was kept
    songTitle: song?.title ?? build.songTitle ?? null,
    style,
  });
}

// Star or unstar a video: { isFavourite }.
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = z.object({ isFavourite: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That change isn't valid." }, { status: 400 });
  const [row] = await db.update(schema.videos).set({ isFavourite: parsed.data.isFavourite }).where(eq(schema.videos.id, id)).returning({ id: schema.videos.id });
  if (!row) return notFound();
  return Response.json({ ok: true });
}

// Delete the video and its MP4 (the build goes with it when it has no other videos).
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const video = await db.query.videos.findFirst({ where: eq(schema.videos.id, id) });
  if (!video) return notFound();
  if (video.status === "running") return Response.json({ error: "Wait for the render to finish first." }, { status: 409 });
  await cancelUnsentPosts([id]); // posts not sent yet go with it; sent ones stay
  await db.delete(schema.videos).where(eq(schema.videos.id, id));
  const others = await db.query.videos.findFirst({ where: eq(schema.videos.buildId, video.buildId) });
  if (!others) await db.delete(schema.builds).where(eq(schema.builds.id, video.buildId));
  if (video.filePath) await rm(safeDataPath(video.filePath), { force: true });
  return new Response(null, { status: 204 });
}
