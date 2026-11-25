import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueueClip } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Try a failed download or conversion again.
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Clip not found." }, { status: 404 });
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id) });
  if (!clip) return Response.json({ error: "Clip not found." }, { status: 404 });
  if (clip.status !== "failed") return Response.json({ error: "This clip isn't failed." }, { status: 409 });
  await db.update(schema.clips).set({ status: "queued", progress: 0, error: null }).where(eq(schema.clips.id, id));
  await enqueueClip({ clipId: id });
  return Response.json({ ok: true });
}
