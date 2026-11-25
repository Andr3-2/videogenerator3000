import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Rename a mood. Renaming it to another mood's name merges the two.
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Mood not found." }, { status: 404 });
  const parsed = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the mood a name." }, { status: 400 });
  const name = parsed.data.name;
  const other = await db.query.moods.findFirst({ where: and(sql`lower(${schema.moods.name}) = lower(${name})`, ne(schema.moods.id, id)) });
  if (other) {
    // Merge: move this mood's clips to the other mood, then remove this one.
    await db.transaction(async (tx) => {
      await tx.execute(sql`insert into clip_moods (clip_id, mood_id) select clip_id, ${other.id} from clip_moods where mood_id = ${id} on conflict do nothing`);
      await tx.delete(schema.moods).where(eq(schema.moods.id, id));
    });
    return Response.json({ mergedInto: other.id });
  }
  const [row] = await db.update(schema.moods).set({ name }).where(eq(schema.moods.id, id)).returning();
  return Response.json(row);
}

// Delete a mood. Its clips stay in the library; they just lose this tag.
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Mood not found." }, { status: 404 });
  await db.delete(schema.moods).where(eq(schema.moods.id, id));
  return new Response(null, { status: 204 });
}
