import { and, eq, gte, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { PostMetrics } from "@/db/schema";
import { latestMetrics, type SyncResult } from "@/lib/metrics";
import type { PlatformId } from "@/lib/platforms";
import { getBandSetting } from "@/lib/bands";
import { currentBand } from "@/lib/current-band";

const DAY = 24 * 3600_000;
/** Audience: views on YouTube and TikTok, reach on Instagram (what each platform reports through Buffer). */
const audienceOf = (platform: PlatformId, m: PostMetrics | undefined) => (platform === "instagram" ? m?.reach : (m?.views ?? m?.reach));
/** Add two posts' numbers; a number missing from both stays missing. */
const sumMetrics = (a: PostMetrics | null, b: PostMetrics): PostMetrics => {
  const out: PostMetrics = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b) as [keyof PostMetrics, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
};
const add = (a: number | null, b: number | undefined) => (b === undefined ? a : (a ?? 0) + b);

// The dashboard for ?period=7|30|all: totals, one card per platform, and every posted video with its numbers.
// Periods count the posts sent in that window, with each post's newest numbers.
export async function GET(request: Request) {
  const period = new URL(request.url).searchParams.get("period") ?? "30";
  const days = period === "7" ? 7 : period === "all" ? null : 30;
  const since = days ? new Date(Date.now() - days * DAY) : null;
  const band = await currentBand();

  const rows = await db
    .select({
      id: schema.posts.id,
      platform: schema.posts.platform,
      sentAt: schema.posts.sentAt,
      publicUrl: schema.posts.publicUrl,
      videoId: schema.posts.videoId,
      videoIndex: schema.videos.index,
      spec: schema.videos.spec,
      buildMode: schema.builds.mode,
      songTitle: schema.builds.songTitle,
      liveSongTitle: schema.songs.title,
    })
    .from(schema.posts)
    .leftJoin(schema.videos, eq(schema.posts.videoId, schema.videos.id))
    .leftJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
    .where(
      and(
        eq(schema.posts.bandId, band.id),
        eq(schema.posts.status, "sent"),
        isNotNull(schema.posts.sentAt),
        since ? gte(schema.posts.sentAt, since) : undefined,
      ),
    );
  // Weekly bars always cover the last 4 weeks, whatever the period.
  const weekRows =
    since && days! >= 28
      ? rows
      : await db
          .select({ id: schema.posts.id, platform: schema.posts.platform, sentAt: schema.posts.sentAt })
          .from(schema.posts)
          .where(and(eq(schema.posts.bandId, band.id), eq(schema.posts.status, "sent"), gte(schema.posts.sentAt, new Date(Date.now() - 28 * DAY))));

  const metrics = await latestMetrics([...new Set([...rows, ...weekRows].map((r) => r.id))]);
  const styleNames = new Map(
    (await db.select({ id: schema.captionStyles.id, name: schema.captionStyles.name }).from(schema.captionStyles)).map((s) => [s.id, s.name]),
  );
  const now = Date.now();

  // Totals
  const totals = { audience: null as number | null, likes: null as number | null, comments: null as number | null, shares: null as number | null };
  const audienceBy: Record<PlatformId, number | null> = { instagram: null, tiktok: null, youtube: null };
  // Platform cards
  const keys = ["reach", "impressions", "views", "likes", "comments", "shares", "saves", "follows"] as const;
  const platforms = Object.fromEntries(
    (["instagram", "tiktok", "youtube"] as PlatformId[]).map((p) => [
      p,
      { posts: 0, metrics: Object.fromEntries(keys.map((k) => [k, null])) as Record<(typeof keys)[number], number | null>, weeks: [0, 0, 0, 0] },
    ]),
  ) as Record<PlatformId, { posts: number; metrics: Record<(typeof keys)[number], number | null>; weeks: number[] }>;
  // Videos
  type VideoRow = {
    videoId: string | null;
    title: string;
    songTitle: string | null;
    style: string | null;
    postedAt: string;
    syncing: boolean;
    /** Per platform: the numbers of all this video's posts there, summed, and each post (a video can be posted twice). */
    platforms: Partial<Record<PlatformId, { metrics: PostMetrics | null; posts: { metrics: PostMetrics | null; publicUrl: string | null; sentAt: string }[] }>>;
    audience: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  };
  const videos = new Map<string, VideoRow>();

  for (const r of rows) {
    const m = metrics.get(r.id)?.metrics;
    const a = audienceOf(r.platform, m);
    totals.audience = add(totals.audience, a);
    audienceBy[r.platform] = add(audienceBy[r.platform], a);
    totals.likes = add(totals.likes, m?.likes);
    totals.comments = add(totals.comments, m?.comments);
    totals.shares = add(totals.shares, m?.shares);
    const card = platforms[r.platform];
    card.posts++;
    for (const k of keys) card.metrics[k] = add(card.metrics[k], m?.[k]);

    const key = r.videoId ?? `post-${r.id}`;
    const spec = r.spec;
    const v =
      videos.get(key) ??
      ({
        videoId: r.videoId,
        title: `${spec?.partName ?? "Video"}${r.buildMode === "batch" && r.videoIndex ? ` · #${r.videoIndex}` : r.buildMode === "single" ? " · single" : ""}`,
        songTitle: r.liveSongTitle ?? r.songTitle,
        style: spec?.captionStyleId ? (styleNames.get(spec.captionStyleId) ?? null) : null,
        postedAt: r.sentAt!.toISOString(),
        syncing: false,
        platforms: {},
        audience: null,
        likes: null,
        comments: null,
        shares: null,
      } satisfies VideoRow);
    if (r.sentAt!.toISOString() < v.postedAt) v.postedAt = r.sentAt!.toISOString();
    const on = (v.platforms[r.platform] ??= { metrics: null, posts: [] });
    on.posts.push({ metrics: m ?? null, publicUrl: r.publicUrl, sentAt: r.sentAt!.toISOString() });
    on.posts.sort((x, y) => x.sentAt.localeCompare(y.sentAt));
    if (m) on.metrics = sumMetrics(on.metrics, m);
    if (!m && now - r.sentAt!.getTime() < 2 * DAY) v.syncing = true;
    v.audience = add(v.audience, a);
    v.likes = add(v.likes, m?.likes);
    v.comments = add(v.comments, m?.comments);
    v.shares = add(v.shares, m?.shares);
    videos.set(key, v);
  }
  for (const r of weekRows) {
    const ago = Math.floor((now - r.sentAt!.getTime()) / (7 * DAY));
    if (ago < 4) platforms[r.platform].weeks[3 - ago] += audienceOf(r.platform, metrics.get(r.id)?.metrics) ?? 0;
  }

  return Response.json({
    period,
    lastSync: await getBandSetting<SyncResult>(band.id, "metrics.lastSync"),
    totals: {
      ...totals,
      audienceBy,
      videos: new Set(rows.map((r) => r.videoId)).size,
      posts: rows.length,
      platformsUsed: new Set(rows.map((r) => r.platform)).size,
    },
    platforms,
    videos: [...videos.values()],
  });
}
