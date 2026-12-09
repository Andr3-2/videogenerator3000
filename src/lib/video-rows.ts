import { desc, eq, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { VideoRow } from "@/lib/video-groups";

/** Made videos matching `where` (on builds or videos), newest first, as the video lists show them. Server only. */
export async function videoRows(where: SQL | undefined): Promise<VideoRow[]> {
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
      songId: schema.builds.songId,
      songTitle: sql<string | null>`coalesce(${schema.songs.title}, ${schema.builds.songTitle})`,
    })
    .from(schema.videos)
    .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
    .leftJoin(schema.captionStyles, sql`${schema.captionStyles.id}::text = ${schema.videos.spec}->>'captionStyleId'`)
    .where(where)
    .orderBy(desc(schema.videos.createdAt));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
