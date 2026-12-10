import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { renderQueue } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Stop a render that's waiting, running or paused: the video is marked failed ("Stopped"), so Try again and Delete
// work on it. A running render stops within a couple of seconds, once the worker sees it (worker/render.ts).
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Video not found." }, { status: 404 });
  const [row] = await db
    .update(schema.videos)
    .set({ status: "failed", progress: 0, error: "Stopped before it finished." })
    .where(and(eq(schema.videos.id, id), inArray(schema.videos.status, ["queued", "running", "paused"])))
    .returning({ id: schema.videos.id });
  if (!row) return Response.json({ error: "This video isn't rendering." }, { status: 409 });
  // Take its job off the queue, so the worker doesn't even pick it up (it would skip it anyway).
  try {
    const waiting = await renderQueue().getJobs(["waiting", "delayed", "prioritized"]);
    await Promise.all(waiting.filter((j) => j?.data?.videoId === id).map((j) => j.remove().catch(() => undefined)));
  } catch {
    /* skipped by the worker */
  }
  return Response.json({ ok: true });
}
