import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/** What depends on a song: shown before deleting it, so the choice is an informed one. */
export async function songAttachments(songId: string) {
  const videos = await db
    .select({ id: schema.videos.id, status: schema.videos.status })
    .from(schema.videos)
    .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .where(eq(schema.builds.songId, songId));
  const ids = videos.map((v) => v.id);
  const posts = ids.length
    ? await db
        .select({ status: schema.posts.status, count: sql<number>`count(*)::int` })
        .from(schema.posts)
        .where(and(inArray(schema.posts.videoId, ids)))
        .groupBy(schema.posts.status)
    : [];
  const count = (...s: string[]) => posts.filter((p) => s.includes(p.status)).reduce((n, p) => n + p.count, 0);
  return {
    videos: videos.length,
    rendering: videos.filter((v) => v.status === "queued" || v.status === "running").length,
    scheduledPosts: count("scheduled", "sending", "failed"),
    sentPosts: count("sent"),
  };
}
