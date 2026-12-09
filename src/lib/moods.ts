import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/** Turn mood ids and/or new mood names into mood ids, creating new moods (case-insensitively unique). */
export async function resolveMoods(input: { ids?: string[]; names?: string[] }) {
  const ids = new Set(input.ids ?? []);
  for (const raw of input.names ?? []) {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!name) continue;
    const existing = await db.query.moods.findFirst({ where: sql`lower(${schema.moods.name}) = lower(${name})` });
    if (existing) ids.add(existing.id);
    else {
      const [row] = await db.insert(schema.moods).values({ name }).onConflictDoNothing().returning();
      if (row) ids.add(row.id);
    }
  }
  if (!ids.size) return [];
  const rows = await db.select({ id: schema.moods.id }).from(schema.moods).where(inArray(schema.moods.id, [...ids]));
  return rows.map((r) => r.id);
}

/** Replace a clip's moods. */
export async function setClipMoods(clipId: string, moodIds: string[]) {
  await db.transaction(async (tx) => {
    await tx.delete(schema.clipMoods).where(eq(schema.clipMoods.clipId, clipId));
    if (moodIds.length) await tx.insert(schema.clipMoods).values(moodIds.map((moodId) => ({ clipId, moodId }))).onConflictDoNothing();
  });
}

/** Add moods to a clip, keeping the ones it has. */
export async function addClipMoods(clipId: string, moodIds: string[]) {
  if (moodIds.length) await db.insert(schema.clipMoods).values(moodIds.map((moodId) => ({ clipId, moodId }))).onConflictDoNothing();
}

/** Ready clips that have any of the given moods. */
export async function clipsWithMoods(moodIds: string[]) {
  if (!moodIds.length) return [];
  return db
    .selectDistinct({ id: schema.clips.id, durationMs: schema.clips.durationMs, sourceId: schema.clips.parentId })
    .from(schema.clips)
    .innerJoin(schema.clipMoods, eq(schema.clipMoods.clipId, schema.clips.id))
    .where(and(inArray(schema.clipMoods.moodId, moodIds), eq(schema.clips.status, "done"), eq(schema.clips.isSource, false)));
}
