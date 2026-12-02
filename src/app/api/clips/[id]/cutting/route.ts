import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { removeClipFiles } from "@/lib/clip-files";
import { enqueueClip } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ action: z.enum(["pause", "resume", "stop"]) });

// Pause, resume or stop cutting a source into clips. Pause: the clips not made yet wait (the one converting stops
// within a second). Stop: they're removed; the finished ones stay, and "Cut more clips" can make the rest later.
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Source not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Say pause, resume or stop." }, { status: 400 });
  const { action } = parsed.data;
  const pieces = eq(schema.clips.parentId, id);

  if (action === "pause") {
    const rows = await db
      .update(schema.clips)
      .set({ status: "paused" })
      .where(and(pieces, inArray(schema.clips.status, ["queued", "running"])))
      .returning({ id: schema.clips.id });
    return Response.json({ count: rows.length });
  }
  if (action === "resume") {
    const rows = await db
      .update(schema.clips)
      .set({ status: "queued", progress: 0 })
      .where(and(pieces, eq(schema.clips.status, "paused")))
      .returning({ id: schema.clips.id });
    for (const r of rows) await enqueueClip({ clipId: r.id });
    return Response.json({ count: rows.length });
  }
  // Stop: the worker sees a deleted clip within a second and stops converting it.
  const rows = await db
    .delete(schema.clips)
    .where(and(pieces, inArray(schema.clips.status, ["queued", "running", "paused"])))
    .returning({ id: schema.clips.id, originalPath: schema.clips.originalPath });
  for (const r of rows) await removeClipFiles(r);
  return Response.json({ count: rows.length });
}
