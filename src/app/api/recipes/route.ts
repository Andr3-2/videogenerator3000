import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { BATCH_SIZES } from "@/lib/batch";

// Saved build choices, by name.
export async function GET() {
  return Response.json(await db.select().from(schema.recipes).orderBy(asc(schema.recipes.name)));
}

const RecipeBody = z.object({
  name: z.string().trim().min(1).max(80),
  moodIds: z.array(z.uuid()).max(50).default([]),
  captionStyleIds: z.array(z.uuid()).max(20).default([]),
  pacing: z.enum(["steady", "smart", "energy"]).default("smart"),
  mode: z.enum(["batch", "single"]).default("batch"),
  batchSize: z.number().int().refine((n) => (BATCH_SIZES as readonly number[]).includes(n)).default(10),
});

// Save the current choices as a recipe. A recipe with the same name (any case) is updated instead.
export async function POST(request: Request) {
  const parsed = RecipeBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That recipe isn't valid." }, { status: 400 });
  const r = parsed.data;
  const all = await db.select().from(schema.recipes);
  const same = all.find((x) => x.name.toLowerCase() === r.name.toLowerCase());
  if (same) {
    const [row] = await db.update(schema.recipes).set(r).where(eqId(same.id)).returning();
    return Response.json(row);
  }
  const [row] = await db.insert(schema.recipes).values(r).returning();
  return Response.json(row, { status: 201 });
}

const eqId = (id: string) => eq(schema.recipes.id, id);
