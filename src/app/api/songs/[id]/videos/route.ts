import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// The song's videos, newest first, with their build (videos of one batch share a buildId).
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json([], { status: 404 });
  const rows = await db
    .select({
      id: schema.videos.id,
      status: schema.videos.status,
      progress: schema.videos.progress,
      createdAt: schema.videos.createdAt,
      startMs: sql<number>`coalesce((${schema.videos.spec}->>'startMs')::int, ${schema.builds.startMs})`,
      endMs: sql<number>`coalesce((${schema.videos.spec}->>'endMs')::int, ${schema.builds.endMs})`,
      partName: sql<string | null>`${schema.videos.spec}->>'partName'`,
      styleName: schema.captionStyles.name,
      buildId: schema.builds.id,
      mode: schema.builds.mode,
      batchSize: schema.builds.batchSize,
      isFavourite: schema.videos.isFavourite,
    })
    .from(schema.videos)
    .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .leftJoin(schema.captionStyles, sql`${schema.captionStyles.id}::text = ${schema.videos.spec}->>'captionStyleId'`)
    .where(eq(schema.builds.songId, id))
    .orderBy(desc(schema.videos.createdAt));
  return Response.json(rows);
}
