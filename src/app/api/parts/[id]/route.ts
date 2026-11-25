import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Part not found." }, { status: 404 });

const Patch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  startMs: z.number().int().min(0).optional(),
  endMs: z.number().int().min(1).optional(),
});

// Rename a part, or move it (new start and end). Videos already made keep the times they were made with.
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those part details aren't valid." }, { status: 400 });
  const part = await db.query.songParts.findFirst({ where: eq(schema.songParts.id, id) });
  if (!part) return notFound();
  const next = { ...part, ...parsed.data };
  if (next.endMs - next.startMs < 1000) return Response.json({ error: "A part must be at least a second long." }, { status: 400 });
  const same = await db.query.songParts.findFirst({
    where: and(eq(schema.songParts.songId, part.songId), ne(schema.songParts.id, id), eq(schema.songParts.startMs, next.startMs), eq(schema.songParts.endMs, next.endMs)),
  });
  if (same) return Response.json({ error: `“${same.name}” already covers exactly this stretch.` }, { status: 409 });
  const [row] = await db
    .update(schema.songParts)
    .set({ name: next.name, startMs: next.startMs, endMs: next.endMs })
    .where(eq(schema.songParts.id, id))
    .returning();
  return Response.json(row);
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  await db.delete(schema.songParts).where(eq(schema.songParts.id, id));
  return new Response(null, { status: 204 });
}
