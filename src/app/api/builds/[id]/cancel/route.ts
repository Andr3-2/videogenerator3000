import { rm } from "node:fs/promises";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { cancelUnsentPosts } from "@/lib/posts";
import { renderQueue } from "@/lib/queue";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Cancel a batch: the videos not rendered yet are removed (the one rendering stops within a couple of seconds,
// once the worker sees its video is gone). Finished videos stay unless { deleteFinished: true }.
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Batch not found." }, { status: 404 });
  const { deleteFinished } = z.object({ deleteFinished: z.boolean().default(false) }).parse((await request.json().catch(() => null)) ?? {});
  const videos = await db.select().from(schema.videos).where(eq(schema.videos.buildId, id));
  if (!videos.length) return Response.json({ error: "Batch not found." }, { status: 404 });

  const doomed = videos.filter((v) => v.status === "queued" || v.status === "running" || v.status === "paused" || deleteFinished);
  await cancelUnsentPosts(doomed.map((v) => v.id));
  if (doomed.length) await db.delete(schema.videos).where(inArray(schema.videos.id, doomed.map((v) => v.id)));
  await Promise.all(doomed.filter((v) => v.filePath).map((v) => rm(safeDataPath(v.filePath!), { force: true })));

  // Take their jobs off the render queue, so the worker doesn't even pick them up.
  const ids = new Set(doomed.map((v) => v.id));
  try {
    const waiting = await renderQueue().getJobs(["waiting", "delayed", "prioritized"]);
    await Promise.all(waiting.filter((j) => ids.has((j.data as { videoId?: string }).videoId ?? "")).map((j) => j.remove().catch(() => undefined)));
  } catch {
    /* the worker skips deleted videos anyway */
  }

  const left = videos.length - doomed.length;
  if (!left) await db.delete(schema.builds).where(eq(schema.builds.id, id));
  return Response.json({ removed: doomed.length, left });
}
