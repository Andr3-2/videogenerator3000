import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { cutIntoClips } from "@/lib/clip-cut";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  startMs: z.number().int().min(0),
  endMs: z.number().int().positive(),
  pieceMs: z.union([z.literal(5000), z.literal(10000), z.literal(15000)]),
  // The original's length as the browser measured it, for clips processed before the app stored it.
  originalDurationMs: z.number().int().positive().optional(),
});

// Cut a part of a clip's original into 5, 10 or 15 s clips. The clip becomes a source (a page holding them);
// cutting a source again adds more clips to it.
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Clip not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those cut settings aren't valid." }, { status: 400 });
  const b = parsed.data;
  let clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id) });
  if (!clip) return Response.json({ error: "Clip not found." }, { status: 404 });
  if (clip.parentId) return Response.json({ error: "Cut the source instead: this clip was already cut from it." }, { status: 400 });
  if (clip.status !== "done" || !clip.originalPath) return Response.json({ error: "Wait until this clip has finished processing." }, { status: 409 });
  if (!clip.originalDurationMs && b.originalDurationMs) {
    [clip] = await db.update(schema.clips).set({ originalDurationMs: b.originalDurationMs }).where(eq(schema.clips.id, id)).returning();
  }
  const result = await cutIntoClips(clip, b.startMs, b.endMs, b.pieceMs);
  if (!result.ids.length && !result.skipped) return Response.json({ error: "Choose a part at least 3 seconds long." }, { status: 400 });
  return Response.json(result, { status: 201 });
}
