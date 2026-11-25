import { and, asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { resolveMoods } from "@/lib/moods";

// Every mood with how many clips it has (sources don't count: their clips do).
export async function GET() {
  const rows = await db
    .select({ id: schema.moods.id, name: schema.moods.name, isDefault: schema.moods.isDefault, clips: count(schema.clips.id) })
    .from(schema.moods)
    .leftJoin(schema.clipMoods, eq(schema.clipMoods.moodId, schema.moods.id))
    .leftJoin(schema.clips, and(eq(schema.clips.id, schema.clipMoods.clipId), eq(schema.clips.isSource, false)))
    .groupBy(schema.moods.id)
    .orderBy(asc(schema.moods.name));
  return Response.json(rows);
}

// Create a mood (or return the one with the same name, ignoring case).
export async function POST(request: Request) {
  const parsed = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the mood a name." }, { status: 400 });
  const [id] = await resolveMoods({ names: [parsed.data.name] });
  const mood = await db.query.moods.findFirst({ where: eq(schema.moods.id, id) });
  return Response.json(mood, { status: 201 });
}
