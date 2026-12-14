import { and, asc, desc, eq, gte, inArray, lt, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { POST_PLATFORMS, withPostingDefaults, type PostingDefaults } from "@/lib/posting";
import { getBandSetting, setBandSetting } from "@/lib/bands";
import { currentBand } from "@/lib/current-band";

// Posts with what they post: ?from=&to= (ISO, by scheduled time), ?status=scheduled|sending|sent|failed (repeatable),
// ?videoId= (repeatable), ?build= (a batch's videos), ?band= (a band other than the current one). Lists (Posts, Calendar) are the current band's; a video's or a
// batch's own posts are whichever band they belong to.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const where: SQL[] = [];
  const from = q.get("from");
  const to = q.get("to");
  if (from && !Number.isNaN(Date.parse(from))) where.push(gte(schema.posts.scheduledAt, new Date(from)));
  if (to && !Number.isNaN(Date.parse(to))) where.push(lt(schema.posts.scheduledAt, new Date(to)));
  const statuses = q.getAll("status").filter((s): s is "scheduled" | "sending" | "sent" | "failed" => ["scheduled", "sending", "sent", "failed"].includes(s));
  if (statuses.length) where.push(inArray(schema.posts.status, statuses));
  const videoIds = q.getAll("videoId").filter((v) => /^[0-9a-f-]{36}$/.test(v));
  if (videoIds.length) where.push(inArray(schema.posts.videoId, videoIds));
  const build = q.get("build");
  if (build && /^[0-9a-f-]{36}$/.test(build)) where.push(eq(schema.videos.buildId, build));
  const band = q.get("band");
  if (band && /^[0-9a-f-]{36}$/.test(band)) where.push(eq(schema.posts.bandId, band));
  else if (!videoIds.length && !build) where.push(eq(schema.posts.bandId, (await currentBand()).id));

  const rows = await db
    .select({
      id: schema.posts.id,
      bandId: schema.posts.bandId,
      platform: schema.posts.platform,
      status: schema.posts.status,
      scheduledAt: schema.posts.scheduledAt,
      sentAt: schema.posts.sentAt,
      text: schema.posts.text,
      title: schema.posts.title,
      error: schema.posts.error,
      retryAfter: schema.posts.retryAfter,
      publicUrl: schema.posts.publicUrl,
      videoId: schema.posts.videoId,
      videoIndex: schema.videos.index,
      buildId: schema.videos.buildId,
      mode: schema.builds.mode,
      songId: schema.builds.songId,
      songTitle: schema.builds.songTitle,
      liveSongTitle: schema.songs.title,
    })
    .from(schema.posts)
    .leftJoin(schema.videos, eq(schema.posts.videoId, schema.videos.id))
    .leftJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(statuses.length === 1 && statuses[0] === "sent" ? desc(schema.posts.scheduledAt) : asc(schema.posts.scheduledAt))
    .limit(1000);
  return Response.json(rows.map(({ liveSongTitle, ...r }) => ({ ...r, songTitle: liveSongTitle ?? r.songTitle })));
}

const Create = z.object({
  items: z
    .array(z.object({ videoId: z.uuid(), platform: z.enum(["instagram", "youtube", "tiktok"]), scheduledAt: z.iso.datetime({ offset: true }) }))
    .min(1)
    .max(200),
  // One caption per platform, and the YouTube title (the same for every video of this posting).
  captions: z
    .object({ instagram: z.string().max(2200), youtube: z.string().max(5000), tiktok: z.string().max(2200) })
    .partial()
    .default({}),
  youtubeTitle: z.string().trim().max(100).optional(),
});

// Schedule posts (a time of "now" posts within half a minute). Each video on each platform is one post.
export async function POST(request: Request) {
  const parsed = Create.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those posts aren't valid." }, { status: 400 });
  const { items, captions, youtubeTitle } = parsed.data;

  // The videos' band: its Buffer channels send them (a posting is always one song's videos, so one band).
  const ids = [...new Set(items.map((i) => i.videoId))];
  const videos = await db
    .select({ id: schema.videos.id, filePath: schema.videos.filePath, bandId: schema.builds.bandId })
    .from(schema.videos)
    .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .where(inArray(schema.videos.id, ids));
  if (videos.length !== ids.length || videos.some((v) => !v.filePath)) return Response.json({ error: "Only finished videos can be posted." }, { status: 409 });
  const bandIds = [...new Set(videos.map((v) => v.bandId))];
  if (bandIds.length !== 1 || !bandIds[0]) return Response.json({ error: "Post one band's videos at a time." }, { status: 400 });
  const bandId = bandIds[0];

  const defaults = withPostingDefaults(await getBandSetting<Partial<PostingDefaults>>(bandId, "posting.defaults"));
  const missing = [...new Set(items.map((i) => i.platform))].filter((p) => !defaults[p].channelId);
  if (missing.length) return Response.json({ error: `Choose a Buffer channel for ${missing.join(" and ")} in Settings first.` }, { status: 409 });
  if (items.some((i) => i.platform === "youtube") && !youtubeTitle) return Response.json({ error: "YouTube needs a title." }, { status: 400 });

  const rows = await db
    .insert(schema.posts)
    .values(
      items.map((i) => ({
        bandId,
        videoId: i.videoId,
        platform: i.platform,
        scheduledAt: new Date(i.scheduledAt),
        text: captions[i.platform] ?? "",
        title: i.platform === "youtube" ? youtubeTitle : null,
        status: "scheduled" as const,
      })),
    )
    .returning({ id: schema.posts.id });

  // Offer these captions again next time.
  for (const p of POST_PLATFORMS) if (captions[p] !== undefined) defaults[p].caption = captions[p]!;
  await setBandSetting(bandId, "posting.defaults", defaults);
  return Response.json({ created: rows.length }, { status: 201 });
}
