import { desc, eq, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/db";
import { currentBand } from "@/lib/current-band";

// What the quick search (Ctrl+K) can jump to besides pages: the current band's songs and recent batches and videos, and
// the shared caption styles and library sources. Small enough to load whole each time the search opens.
export async function GET() {
  await connection(); // read at request time, never prerendered
  const band = await currentBand();
  const [songs, styles, builds, sources] = await Promise.all([
    db
      .select({ id: schema.songs.id, title: schema.songs.title, archived: sql<boolean>`${schema.songs.archivedAt} is not null` })
      .from(schema.songs)
      .where(eq(schema.songs.bandId, band.id))
      .orderBy(desc(schema.songs.updatedAt))
      .limit(200),
    db.select({ id: schema.captionStyles.id, name: schema.captionStyles.name }).from(schema.captionStyles).orderBy(schema.captionStyles.name),
    db
      .select({
        id: schema.builds.id,
        mode: schema.builds.mode,
        createdAt: schema.builds.createdAt,
        song: sql<string | null>`coalesce(${schema.songs.title}, ${schema.builds.songTitle})`,
        part: schema.songParts.name,
        size: sql<number>`(select count(*) from ${schema.videos} where ${schema.videos.buildId} = ${schema.builds.id})`.mapWith(Number),
        firstVideo: sql<string | null>`(select min(${schema.videos.id}::text) from ${schema.videos} where ${schema.videos.buildId} = ${schema.builds.id})`,
      })
      .from(schema.builds)
      .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
      .leftJoin(schema.songParts, eq(schema.builds.partId, schema.songParts.id))
      .where(eq(schema.builds.bandId, band.id))
      .orderBy(desc(schema.builds.createdAt))
      .limit(60),
    db
      .select({ id: schema.clips.id, name: schema.clips.name, source: schema.clips.source })
      .from(schema.clips)
      .where(eq(schema.clips.isSource, true))
      .orderBy(desc(schema.clips.createdAt))
      .limit(100),
  ]);
  return Response.json({
    songs,
    styles,
    builds: builds
      .filter((b) => b.size > 0)
      .map((b) => ({
        href: b.mode === "batch" ? `/batches/${b.id}` : `/videos/${b.firstVideo}`,
        title: `${b.song ?? "Song"}${b.part ? ` · ${b.part}` : ""}`,
        kind: b.mode === "batch" ? `Batch of ${b.size}` : b.mode === "lyric" ? "Lyric video" : "Single video",
        at: b.createdAt.toISOString(),
      })),
    sources,
  });
}
