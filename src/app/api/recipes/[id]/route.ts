import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Recipe not found." }, { status: 404 });

// Rename a recipe.
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the recipe a name." }, { status: 400 });
  const [row] = await db.update(schema.recipes).set({ name: parsed.data.name }).where(eq(schema.recipes.id, id)).returning();
  return row ? Response.json(row) : notFound();
}

// Delete a recipe. Builds made with it keep their own copy of the choices.
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  await db.delete(schema.recipes).where(eq(schema.recipes.id, id));
  return new Response(null, { status: 204 });
}
