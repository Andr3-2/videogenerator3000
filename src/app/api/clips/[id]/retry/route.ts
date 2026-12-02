import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canResume } from "@/lib/download-control";
import { enqueueClip } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Try a failed (or stopped) download or conversion again, or resume a paused download where it was.
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Clip not found." }, { status: 404 });
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id) });
  if (!clip) return Response.json({ error: "Clip not found." }, { status: 404 });
  if (!canResume(clip.status)) return Response.json({ error: "This clip isn't failed or paused." }, { status: 409 });
  // Resuming keeps the progress: the download carries on from its half-finished file.
  await db
    .update(schema.clips)
    .set({ status: "queued", error: null, ...(clip.status === "paused" ? {} : { progress: 0 }) })
    .where(eq(schema.clips.id, id));
  await enqueueClip({ clipId: id });
  return Response.json({ ok: true });
}
