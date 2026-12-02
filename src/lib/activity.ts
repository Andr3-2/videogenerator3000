import { and, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { isStopped } from "@/lib/download-control";
import { PLATFORM_NAME } from "@/lib/posting";

// The newest things the app is doing or has done, for the trace at the bottom of the menu: renders, posts,
// library downloads and imports, clips being cut, songs being analysed. Work in progress comes first, then the
// most recent finished or failed work.

export type Activity = {
  id: string;
  kind: "render" | "post" | "library" | "cut" | "song";
  status: "running" | "paused" | "done" | "error";
  title: string;
  description?: string;
  href: string;
  /** How long ago it started or finished, in ms (worked out here so the browser doesn't need a clock). */
  agoMs: number;
  /** The band it's for (renders, posts, songs); empty for the shared library. */
  bandId: string | null;
};

const DAY = 24 * 3600_000;
const pct = (p: number | null | undefined) => `${Math.round((p ?? 0) * 100)}%`;
const s = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export async function recentActivity(limit = 5): Promise<Activity[]> {
  const now = Date.now();
  const since = new Date(now - 7 * DAY);
  const out: (Activity & { at: number })[] = [];
  let band: string | null = null; // set by each section below to the band of the line being added
  const add = (a: Omit<Activity, "agoMs" | "bandId"> & { at: Date | null }) => {
    const at = a.at?.getTime() ?? now;
    out.push({ ...a, at, agoMs: Math.max(now - at, 0), bandId: band });
  };

  // Renders: one line per build, from its videos.
  const builds = await db
    .select({
      id: schema.builds.id,
      bandId: schema.builds.bandId,
      mode: schema.builds.mode,
      createdAt: schema.builds.createdAt,
      song: sql<string>`coalesce(${schema.songs.title}, ${schema.builds.songTitle}, 'a song')`,
      total: sql<number>`count(${schema.videos.id})`.mapWith(Number),
      done: sql<number>`count(*) filter (where ${schema.videos.status} = 'done')`.mapWith(Number),
      failed: sql<number>`count(*) filter (where ${schema.videos.status} = 'failed')`.mapWith(Number),
      paused: sql<number>`count(*) filter (where ${schema.videos.status} = 'paused')`.mapWith(Number),
      progress: sql<number>`coalesce(avg(${schema.videos.progress}), 0)`.mapWith(Number),
      firstVideo: sql<string | null>`min(${schema.videos.id}::text)`,
    })
    .from(schema.builds)
    .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
    .innerJoin(schema.videos, eq(schema.videos.buildId, schema.builds.id))
    .where(gte(schema.builds.createdAt, since))
    .groupBy(schema.builds.id, schema.songs.title)
    .orderBy(desc(schema.builds.createdAt))
    .limit(10);
  for (const b of builds) {
    band = b.bandId;
    const batch = b.mode === "batch";
    const href = batch ? `/batches/${b.id}` : b.firstVideo ? `/videos/${b.firstVideo}` : "/";
    const finished = b.done + b.failed;
    if (b.paused && finished + b.paused === b.total)
      add({
        id: `build-${b.id}`,
        kind: "render",
        status: "paused",
        title: batch ? `Paused rendering ${s(b.total, "video")} of ${b.song}` : `Paused rendering a video of ${b.song}`,
        description: `${b.done}/${b.total}`,
        href,
        at: b.createdAt,
      });
    else if (finished < b.total)
      add({
        id: `build-${b.id}`,
        kind: "render",
        status: "running",
        title: batch ? `Rendering ${s(b.total, "video")} of ${b.song}` : `Rendering a video of ${b.song}`,
        description: batch ? `${b.done}/${b.total}` : pct(b.progress),
        href,
        at: b.createdAt,
      });
    else if (b.done === 0) add({ id: `build-${b.id}`, kind: "render", status: "error", title: `Failed to render ${b.song}`, href, at: b.createdAt });
    else
      add({
        id: `build-${b.id}`,
        kind: "render",
        status: b.failed ? "error" : "done",
        title: batch ? `Rendered ${s(b.done, "video")} of ${b.song}` : `Rendered a video of ${b.song}`,
        description: b.failed ? `${b.failed} failed` : undefined,
        href,
        at: b.createdAt,
      });
  }

  // Posts: sending, sent and failed.
  const posts = await db
    .select({
      id: schema.posts.id,
      bandId: schema.posts.bandId,
      platform: schema.posts.platform,
      status: schema.posts.status,
      scheduledAt: schema.posts.scheduledAt,
      sentAt: schema.posts.sentAt,
      song: sql<string | null>`coalesce(${schema.songs.title}, ${schema.builds.songTitle})`,
      index: schema.videos.index,
    })
    .from(schema.posts)
    .leftJoin(schema.videos, eq(schema.posts.videoId, schema.videos.id))
    .leftJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .leftJoin(schema.songs, eq(schema.builds.songId, schema.songs.id))
    .where(
      and(
        inArray(schema.posts.status, ["sending", "sent", "failed"]),
        or(gte(schema.posts.sentAt, since), and(isNull(schema.posts.sentAt), gte(schema.posts.scheduledAt, since))),
      ),
    )
    .orderBy(desc(sql`coalesce(${schema.posts.sentAt}, ${schema.posts.scheduledAt})`))
    .limit(10);
  for (const p of posts) {
    band = p.bandId;
    const name = PLATFORM_NAME[p.platform];
    const what = p.song ? `${p.song}${p.index ? ` · #${p.index}` : ""}` : undefined;
    if (p.status === "sending")
      add({ id: `post-${p.id}`, kind: "post", status: "running", title: `Posting to ${name}`, description: what, href: "/posts", at: p.scheduledAt });
    else if (p.status === "sent")
      add({ id: `post-${p.id}`, kind: "post", status: "done", title: `Posted to ${name}`, description: what, href: "/posts", at: p.sentAt });
    else add({ id: `post-${p.id}`, kind: "post", status: "error", title: `Failed to post to ${name}`, description: what, href: "/posts", at: p.scheduledAt });
  }

  // Library: downloads and imports (clips not cut from a source). Shared by every band.
  band = null;
  const clips = await db
    .select({
      id: schema.clips.id,
      name: schema.clips.name,
      source: schema.clips.source,
      status: schema.clips.status,
      progress: schema.clips.progress,
      error: schema.clips.error,
      isSource: schema.clips.isSource,
      createdAt: schema.clips.createdAt,
    })
    .from(schema.clips)
    .where(and(isNull(schema.clips.parentId), gte(schema.clips.createdAt, since)))
    .orderBy(desc(schema.clips.createdAt))
    .limit(10);
  for (const c of clips) {
    const name = c.name?.trim() || "a clip";
    const downloaded = c.source === "pexels" || c.source === "pixabay" || c.source === "youtube";
    const href = c.isSource ? `/library/${c.id}` : "/library";
    // A source only downloads: that is the first 40% of a clip's bar (worker/clips.ts).
    const progress = c.isSource ? Math.min(c.progress / 0.4, 1) : c.progress;
    if (c.status === "queued" || c.status === "running")
      add({
        id: `clip-${c.id}`,
        kind: "library",
        status: "running",
        title: `${downloaded ? "Downloading" : "Importing"} ${name}`,
        description: pct(progress),
        href,
        at: c.createdAt,
      });
    else if (c.status === "paused")
      add({ id: `clip-${c.id}`, kind: "library", status: "paused", title: `Paused downloading ${name}`, description: pct(progress), href, at: c.createdAt });
    else if (c.status === "failed" && isStopped(c.error))
      add({ id: `clip-${c.id}`, kind: "library", status: "done", title: `Stopped ${downloaded ? "downloading" : "importing"} ${name}`, href, at: c.createdAt });
    else if (c.status === "failed")
      add({ id: `clip-${c.id}`, kind: "library", status: "error", title: `Failed to ${downloaded ? "download" : "import"} ${name}`, href, at: c.createdAt });
    else add({ id: `clip-${c.id}`, kind: "library", status: "done", title: `Added ${name} to the library`, href, at: c.createdAt });
  }

  // Cutting: the pieces of each source, as one line.
  const cuts = await db
    .select({
      parentId: schema.clips.parentId,
      name: sql<string | null>`max(p.name)`,
      total: sql<number>`count(*)`.mapWith(Number),
      done: sql<number>`count(*) filter (where ${schema.clips.status} = 'done')`.mapWith(Number),
      failed: sql<number>`count(*) filter (where ${schema.clips.status} = 'failed')`.mapWith(Number),
      at: sql<Date>`max(${schema.clips.createdAt})`.mapWith((v: string | Date) => new Date(v)),
    })
    .from(schema.clips)
    .innerJoin(sql`${schema.clips} as p`, sql`p.id = ${schema.clips.parentId}`)
    .where(and(isNotNull(schema.clips.parentId), gte(schema.clips.createdAt, since)))
    .groupBy(schema.clips.parentId)
    .orderBy(desc(sql`max(${schema.clips.createdAt})`))
    .limit(6);
  for (const c of cuts) {
    const name = c.name?.trim() || "a video";
    const href = `/library/${c.parentId}`;
    if (c.done + c.failed < c.total)
      add({
        id: `cut-${c.parentId}`,
        kind: "cut",
        status: "running",
        title: `Cutting ${name} into clips`,
        description: `${c.done}/${c.total}`,
        href,
        at: c.at,
      });
    else
      add({
        id: `cut-${c.parentId}`,
        kind: "cut",
        status: c.failed ? "error" : "done",
        title: `Cut ${name} into ${s(c.done, "clip")}`,
        description: c.failed ? `${c.failed} failed` : undefined,
        href,
        at: c.at,
      });
  }

  // Songs being transcribed or analysed, and recent results.
  const songs = await db
    .select({
      id: schema.songs.id,
      bandId: schema.songs.bandId,
      title: schema.songs.title,
      status: schema.songs.analysisStatus,
      stage: schema.songs.analysisStage,
      progress: schema.songs.analysisProgress,
      updatedAt: schema.songs.updatedAt,
    })
    .from(schema.songs)
    .where(gte(schema.songs.updatedAt, since))
    .orderBy(desc(schema.songs.updatedAt))
    .limit(6);
  for (const g of songs) {
    band = g.bandId;
    const href = `/songs/${g.id}`;
    if (g.status === "transcribing" || g.status === "analysing")
      add({
        id: `song-${g.id}`,
        kind: "song",
        status: "running",
        title: `${g.status === "transcribing" ? "Transcribing" : "Analysing"} ${g.title}`,
        description: g.stage ? `${g.stage} · ${pct(g.progress)}` : pct(g.progress),
        href,
        at: g.updatedAt,
      });
    else if (g.status === "failed") add({ id: `song-${g.id}`, kind: "song", status: "error", title: `Failed to analyse ${g.title}`, href, at: g.updatedAt });
    else if (g.status === "ready") add({ id: `song-${g.id}`, kind: "song", status: "done", title: `Analysed ${g.title}`, href, at: g.updatedAt });
    else if (g.status === "awaiting_review")
      add({ id: `song-${g.id}`, kind: "song", status: "done", title: `Transcribed ${g.title}`, description: "Check the lyrics", href, at: g.updatedAt });
  }

  return out.sort((a, b) => ((a.status === "running") !== (b.status === "running") ? (a.status === "running" ? -1 : 1) : b.at - a.at)).slice(0, limit);
}
