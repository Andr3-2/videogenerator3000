import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/db";
import { recentActivity } from "@/lib/activity";
import { bandJson, getBandSetting, listBands } from "@/lib/bands";
import { currentBand } from "@/lib/current-band";
import { getHosting } from "@/lib/hosting-settings";
import { bandPosts } from "@/lib/posting-mode";
import { getSetting } from "@/lib/settings";

// What the app shell polls: the bands and the current one, the activity trace, renders in progress (tab title and
// "done" notifications), failed posts (badge and notifications), how far the current band's setup has got and whether
// it posts at all.
// Renders, failed posts and activity cover every band, each with its band; the sidebar counts use the current band's.
export async function GET() {
  await connection(); // read at request time, never prerendered
  const band = await currentBand();
  const bands = await listBands();
  const since = new Date(Date.now() - 24 * 3600_000);

  const [rendering] = await db
    .select({ n: count() })
    .from(schema.videos)
    .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .where(and(eq(schema.builds.bandId, band.id), inArray(schema.videos.status, ["queued", "running"])));

  // Builds from the last day: the shell notices when one moves from rendering to done.
  const recent = await db
    .select({ id: schema.builds.id, bandId: schema.builds.bandId, mode: schema.builds.mode, songTitle: schema.builds.songTitle, song: schema.songs.title })
    .from(schema.builds)
    .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
    .where(gte(schema.builds.createdAt, since))
    .orderBy(desc(schema.builds.createdAt))
    .limit(10);
  const counts = recent.length
    ? await db
        .select({
          buildId: schema.videos.buildId,
          total: count(),
          done: sql<number>`count(*) filter (where ${schema.videos.status} = 'done')`.mapWith(Number),
          failed: sql<number>`count(*) filter (where ${schema.videos.status} = 'failed')`.mapWith(Number),
          firstVideo: sql<string>`min(${schema.videos.id}::text)`,
        })
        .from(schema.videos)
        .where(
          inArray(
            schema.videos.buildId,
            recent.map((b) => b.id),
          ),
        )
        .groupBy(schema.videos.buildId)
    : [];
  const byBuild = new Map(counts.map((c) => [c.buildId, c]));
  const builds = recent
    .map((b) => {
      const c = byBuild.get(b.id);
      const total = c?.total ?? 0;
      const finished = (c?.done ?? 0) + (c?.failed ?? 0);
      return {
        id: b.id,
        bandId: b.bandId,
        mode: b.mode,
        // From its videos (a build's own status can lag): rendering while any video is still queued or running.
        status: finished < total ? "running" : total > 0 && c?.failed === total ? "failed" : "done",
        title: b.song ?? b.songTitle ?? "Song",
        total: c?.total ?? 0,
        done: c?.done ?? 0,
        failed: c?.failed ?? 0,
        href: b.mode === "batch" ? `/batches/${b.id}` : c?.firstVideo ? `/videos/${c.firstVideo}` : "/",
      };
    })
    .filter((b) => b.total > 0);

  const failedPosts = await db
    .select({ id: schema.posts.id, bandId: schema.posts.bandId, platform: schema.posts.platform, error: schema.posts.error, videoId: schema.posts.videoId })
    .from(schema.posts)
    .where(eq(schema.posts.status, "failed"))
    .orderBy(desc(schema.posts.scheduledAt))
    .limit(50);

  const [[songs], [styles], [clips], bufferKey, channels, pexels, pixabay, youtube, posting, hosting] = await Promise.all([
    db
      .select({ n: count() })
      .from(schema.songs)
      .where(and(eq(schema.songs.bandId, band.id), isNull(schema.songs.archivedAt))),
    // Styles made, saved or renamed here; the untouched starter styles don't count.
    db.select({ n: count() }).from(schema.captionStyles).where(eq(schema.captionStyles.starter, false)),
    db
      .select({ n: count() })
      .from(schema.clips)
      .where(and(eq(schema.clips.status, "done"), eq(schema.clips.isSource, false))),
    getBandSetting<string>(band.id, "buffer.key"),
    getBandSetting<{ channels: unknown[] }[]>(band.id, "buffer.channels"),
    getSetting<string>("stock.pexelsKey"),
    getSetting<string>("stock.pixabayKey"),
    getSetting<string>("stock.youtubeKey"),
    bandPosts(band.id),
    getHosting(),
  ]);

  return Response.json({
    band: bandJson(band),
    bands: bands.map(bandJson),
    activity: await recentActivity(5),
    rendering: rendering.n,
    builds,
    failedPosts,
    setup: {
      done: band.setupDone,
      songs: songs.n,
      styles: styles.n,
      clips: clips.n,
      stock: !!(pexels || pixabay || youtube),
      buffer: !!bufferKey && (channels ?? []).some((o) => o.channels.length > 0),
      // Whether the band posts at all (else only makes videos), and whether video hosting (shared) is set up.
      posting,
      hosting: !!hosting,
    },
  });
}

// The current band's setup guide: finished or skipped ({ done: true }), or opened again ({ done: false }).
export async function PATCH(request: Request) {
  const { done } = (await request.json()) as { done: boolean };
  const band = await currentBand();
  await db.update(schema.bands).set({ setupDone: !!done }).where(eq(schema.bands.id, band.id));
  return Response.json({ done: !!done });
}
