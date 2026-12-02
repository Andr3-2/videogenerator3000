import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { enqueueRender } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ action: z.enum(["pause", "resume"]) });

// Pause a batch: the videos not rendered yet wait, and the one rendering stops within a couple of seconds (it starts
// over when resumed: a render can't carry on halfway). Resume puts them back in line. Finished videos aren't touched.
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Batch not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Say pause or resume." }, { status: 400 });
  const inBatch = eq(schema.videos.buildId, id);

  if (parsed.data.action === "pause") {
    const rows = await db
      .update(schema.videos)
      .set({ status: "paused" })
      .where(and(inBatch, inArray(schema.videos.status, ["queued", "running"])))
      .returning({ id: schema.videos.id });
    return Response.json({ count: rows.length });
  }
  const rows = await db
    .update(schema.videos)
    .set({ status: "queued", progress: 0 })
    .where(and(inBatch, eq(schema.videos.status, "paused")))
    .returning({ id: schema.videos.id, index: schema.videos.index });
  // In their batch order, as when the batch was made.
  for (const r of rows.sort((a, b) => a.index - b.index)) await enqueueRender({ videoId: r.id });
  return Response.json({ count: rows.length });
}
