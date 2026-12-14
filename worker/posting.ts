// The scheduler: sends each post to Buffer when it's due, then follows it until Buffer says sent or failed.
// It runs on a timer in the worker. Posts are rows in `posts`, so the calendar is simply a view of that table.
// Each post goes out through its band's own Buffer account (key and channels); an archived band's posts wait.
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import { db, schema } from "../src/db";
import { BufferRateLimit, fetchPost } from "../src/lib/buffer";
import { explainBufferError, handOver, uploadStillNeeded, type HandOverOutcome, type SharedUpload } from "../src/lib/hand-over";
import { PLATFORM_NAME, withPostingDefaults, type PostingDefaults } from "../src/lib/posting";
import { DAILY_LIMIT, isDailyLimitError, LIMIT_WINDOW_MS, limitNote, nextFreeTime } from "../src/lib/channel-limit";
import type { PlatformId } from "../src/lib/platforms";
import { isMissed, nextTry } from "../src/lib/post-retry";
import { getBandSetting, listBands } from "../src/lib/bands";
import { safeDataPath } from "../src/lib/storage";
import { errorMessage } from "../src/lib/utils";
import { getHosting } from "../src/lib/hosting-settings";
import { deleteObject, deleteObjectQuietly, listObjects, uploadsToSweep, type Hosting } from "../src/lib/video-hosting";

/** Check each sent post with Buffer at most this often, and only a few per round (free plan: 150 requests / 15 min). */
const CHECK_EVERY_MS = Number(process.env.POSTING_CHECK_MS) || 2 * 60_000;
const CHECKS_PER_ROUND = 2;
const SENDS_PER_ROUND = 3;

// After Buffer's rate limit, per band (each band is its own Buffer account).
const pausedUntil = new Map<string, number>();
const paused = (bandId: string | null) => !!bandId && (pausedUntil.get(bandId) ?? 0) > Date.now();

/** A band's Buffer key and posting defaults, read once per round. */
async function bandBuffer(bandId: string) {
  const [key, defaults] = await Promise.all([getBandSetting(bandId, "buffer.key"), getBandSetting<Partial<PostingDefaults>>(bandId, "posting.defaults")]);
  return { key, defaults: withPostingDefaults(defaults) };
}
const lastChecked = new Map<string, number>();

const setPost = (id: string, values: Partial<typeof schema.posts.$inferInsert>) => db.update(schema.posts).set(values).where(eq(schema.posts.id, id));

// ---------- The video's upload, shared by its posts ----------
// A video is uploaded once and its posts that go out around the same time use that copy (videos.hosted_key). It's
// deleted once none of them still needs it (uploadStillNeeded): when Buffer reports the last one sent or failed.

const setVideo = (id: string, values: Partial<typeof schema.videos.$inferInsert>) => db.update(schema.videos).set(values).where(eq(schema.videos.id, id));

const videoPosts = (videoId: string) =>
  db.select({ status: schema.posts.status, scheduledAt: schema.posts.scheduledAt }).from(schema.posts).where(eq(schema.posts.videoId, videoId));

/** Forget an upload (deleted, or its link doesn't answer): only on the video it belongs to, when given. */
const forgetUpload = (key: string, videoId?: string) =>
  db
    .update(schema.videos)
    .set({ hostedKey: null, hostedAt: null })
    .where(and(eq(schema.videos.hostedKey, key), videoId ? eq(schema.videos.id, videoId) : undefined))
    .then(() => undefined);

/**
 * Delete a video's upload unless one of its posts still needs it (call it after saving a post's new status). Never
 * fatal: the sweep catches leftovers.
 */
async function releaseUpload(hosting: Hosting | null, videoId: string | null) {
  if (!hosting || !videoId) return;
  const video = await db.query.videos.findFirst({ where: eq(schema.videos.id, videoId), columns: { hostedKey: true } });
  const key = video?.hostedKey;
  if (!key || uploadStillNeeded(await videoPosts(videoId), new Date())) return;
  // Forgotten even if deleting fails: with no video pointing at it, the sweep deletes it once it's a day old.
  await deleteObjectQuietly(hosting, key, `video ${videoId}`);
  await forgetUpload(key, videoId);
}

/** The video's upload as handOver sees it. */
function sharedUpload(videoId: string, key: string | null): SharedUpload {
  return {
    key,
    save: (k) => setVideo(videoId, { hostedKey: k, hostedAt: new Date() }).then(() => undefined),
    forget: (k) => forgetUpload(k, videoId),
  };
}

/**
 * The safety net: remove files under vg3000/ older than a day that no video's posts still need (worker stopped,
 * a delete failed, a video was deleted). The worker runs it every hour.
 */
export async function sweepHosted(now = new Date()) {
  const hosting = await getHosting();
  if (!hosting) return;
  const keep = new Set<string>();
  const hosted = await db.select({ id: schema.videos.id, key: schema.videos.hostedKey }).from(schema.videos).where(isNotNull(schema.videos.hostedKey));
  for (const v of hosted) if (uploadStillNeeded(await videoPosts(v.id), now)) keep.add(v.key!);
  const stale = uploadsToSweep(await listObjects(hosting), keep, now);
  for (const key of stale) {
    await deleteObject(hosting, key);
    await forgetUpload(key);
  }
  if (stale.length) console.log(`[posting] removed ${stale.length} old upload${stale.length === 1 ? "" : "s"} from video hosting`);
}

// ---------- The channel's daily limit (src/lib/channel-limit.ts) ----------

/** When the band's posts on a platform went out (or were handed over and aren't live yet) in the last 24 hours. */
async function recentSends(bandId: string, platform: PlatformId, now: Date, exceptId: string) {
  const rows = await db
    .select({ sentAt: schema.posts.sentAt })
    .from(schema.posts)
    .where(
      and(
        eq(schema.posts.bandId, bandId),
        eq(schema.posts.platform, platform),
        ne(schema.posts.id, exceptId),
        isNotNull(schema.posts.bufferPostId),
        inArray(schema.posts.status, ["sending", "sent"]),
        or(isNull(schema.posts.sentAt), gt(schema.posts.sentAt, new Date(now.getTime() - LIMIT_WINDOW_MS))),
      ),
    );
  return rows.map((r) => r.sentAt ?? now);
}

/** Move a post to when its channel has room, with a note saying why. */
async function moveForLimit(post: typeof schema.posts.$inferSelect, to: Date) {
  const limit = DAILY_LIMIT[post.platform];
  await setPost(post.id, {
    status: "scheduled",
    scheduledAt: to,
    bufferPostId: null,
    retryAfter: null,
    tries: 0,
    error: limitNote(PLATFORM_NAME[post.platform], post.scheduledAt, limit, post.error),
  });
  console.log(`[posting] ${post.id} moved to ${to.toISOString()} for the ${post.platform} daily limit`);
}

/** On start: posts that were being handed to Buffer when the worker stopped go back in line. */
export async function recoverPosts() {
  await db
    .update(schema.posts)
    .set({ status: "scheduled" })
    .where(and(eq(schema.posts.status, "sending"), isNull(schema.posts.bufferPostId)));
}

export async function postingRound(now = new Date()) {
  await sendDue(now);
  await followSent();
}

async function sendDue(now: Date) {
  const active = new Set((await listBands()).map((b) => b.id));
  const due = (
    await db
      .select()
      .from(schema.posts)
      .where(
        and(
          eq(schema.posts.status, "scheduled"),
          lte(schema.posts.scheduledAt, now),
          // Backing off after a failed try (src/lib/post-retry.ts).
          or(isNull(schema.posts.retryAfter), lte(schema.posts.retryAfter, now)),
        ),
      )
      .orderBy(asc(schema.posts.scheduledAt))
      .limit(50)
  )
    .filter((p) => p.bandId && active.has(p.bandId) && !paused(p.bandId))
    .slice(0, SENDS_PER_ROUND);
  if (!due.length) return;
  // Videos reach Buffer through video hosting (Settings → Video hosting, else MEDIA_S3_* in .env): uploaded just before each post, deleted once it's live.
  const hosting = await getHosting();
  const buffers = new Map<string, Awaited<ReturnType<typeof bandBuffer>>>();

  for (const post of due) {
    const bandId = post.bandId!;
    if (paused(bandId)) continue;
    if (!buffers.has(bandId)) buffers.set(bandId, await bandBuffer(bandId));
    const { key, defaults } = buffers.get(bandId)!;
    // Claim it, so two workers (or two rounds) never send the same post.
    const [claimed] = await db
      .update(schema.posts)
      .set({ status: "sending" })
      .where(and(eq(schema.posts.id, post.id), eq(schema.posts.status, "scheduled")))
      .returning();
    if (!claimed) continue;

    if (isMissed(post.scheduledAt, now)) {
      const when = post.scheduledAt.toLocaleString("en-GB");
      await setPost(post.id, {
        status: "failed",
        retryAfter: null,
        error: post.tries
          ? `Missed: it was due ${when} but couldn't go out within 12 hours (last problem: ${post.error ?? "unknown"}). Pick a new time.`
          : `Missed: it was due ${when} but the app wasn't running then. Pick a new time.`,
      });
      await releaseUpload(hosting, post.videoId);
      continue;
    }
    // The channel's daily limit: wait for room instead of Buffer refusing it.
    const limit = DAILY_LIMIT[post.platform];
    const free = limit ? nextFreeTime(await recentSends(bandId, post.platform, now, post.id), now, limit) : null;
    if (free) {
      await moveForLimit(post, free);
      continue;
    }
    const video = post.videoId
      ? await db.query.videos.findFirst({ where: eq(schema.videos.id, post.videoId), columns: { id: true, filePath: true, hostedKey: true } })
      : null;
    const outcome = await handOver({
      postId: post.id,
      platform: post.platform,
      text: post.text,
      title: post.title,
      videoId: video?.id ?? null,
      file: video?.filePath ? safeDataPath(video.filePath) : null,
      upload: sharedUpload(video?.id ?? "", video?.hostedKey ?? null),
      channelId: defaults[post.platform].channelId,
      bufferKey: key,
      hosting,
    });
    await recordOutcome(post, outcome, now);
    // Not handed over: the upload goes unless a post of the video still needs it (this one too, when it'll be tried again).
    if (outcome.kind !== "sent") await releaseUpload(hosting, post.videoId);
  }
}

/** Save how handing a post over went: handed over, try again later (backing off), or failed. */
async function recordOutcome(post: typeof schema.posts.$inferSelect, outcome: HandOverOutcome, now: Date) {
  switch (outcome.kind) {
    case "sent":
      await setPost(post.id, { bufferPostId: outcome.bufferPostId, error: null, tries: 0, retryAfter: null });
      lastChecked.set(post.id, Date.now()); // give Buffer a moment before the first check
      console.log(`[posting] ${post.id} handed to Buffer as ${outcome.bufferPostId} (${post.platform})`);
      return;
    case "retry": {
      const tries = post.tries + 1;
      const retryAfter = nextTry(tries, now, post.scheduledAt);
      await setPost(post.id, { status: "scheduled", error: outcome.error, tries, retryAfter });
      console.warn(`[posting] ${post.id}: try ${tries} didn't go out; next try ${retryAfter.toISOString()}`);
      return;
    }
    case "paused":
      pausedUntil.set(post.bandId!, Date.now() + outcome.retryAfterMs);
      await setPost(post.id, { status: "scheduled", error: outcome.error });
      return;
    case "failed":
      await setPost(post.id, { status: "failed", error: outcome.error, retryAfter: null });
  }
}

async function followSent() {
  const sending = await db
    .select()
    .from(schema.posts)
    .where(and(eq(schema.posts.status, "sending"), isNotNull(schema.posts.bufferPostId)))
    .orderBy(asc(schema.posts.scheduledAt));
  const now = Date.now();
  const toCheck = sending.filter((p) => !paused(p.bandId) && now - (lastChecked.get(p.id) ?? 0) >= CHECK_EVERY_MS).slice(0, CHECKS_PER_ROUND);
  const keys = new Map<string, string | null>();
  const hosting = toCheck.length ? await getHosting() : null;
  for (const post of toCheck) {
    lastChecked.set(post.id, now);
    const bandId = post.bandId!;
    if (!keys.has(bandId)) keys.set(bandId, await getBandSetting(bandId, "buffer.key"));
    try {
      const b = await fetchPost(post.bufferPostId!, keys.get(bandId)!);
      if (!b) {
        await setPost(post.id, { status: "failed", error: "Buffer no longer has this post (was it deleted in Buffer?)." });
        await releaseUpload(hosting, post.videoId);
      } else if (b.status === "sent") {
        await setPost(post.id, { status: "sent", sentAt: b.sentAt ? new Date(b.sentAt) : new Date(), publicUrl: b.externalLink, error: null });
        lastChecked.delete(post.id);
        await releaseUpload(hosting, post.videoId);
        console.log(`[posting] ${post.id} is live${b.externalLink ? `: ${b.externalLink}` : ""}`);
      } else if (b.status === "error" && isDailyLimitError(b.error) && !isMissed(post.scheduledAt, new Date())) {
        // Refused for the channel's daily limit: move it to when there's room instead of losing it.
        const at = new Date();
        const free = nextFreeTime(await recentSends(bandId, post.platform, at, post.id), at, DAILY_LIMIT[post.platform]);
        lastChecked.delete(post.id);
        await moveForLimit(post, free ?? new Date(at.getTime() + LIMIT_WINDOW_MS));
        await releaseUpload(hosting, post.videoId);
      } else if (b.status === "error") {
        await setPost(post.id, { status: "failed", error: explainBufferError(b.error ?? "Buffer couldn't publish it.") });
        lastChecked.delete(post.id);
        await releaseUpload(hosting, post.videoId);
      }
    } catch (err) {
      if (err instanceof BufferRateLimit) {
        pausedUntil.set(bandId, Date.now() + err.retryAfterS * 1000);
        continue;
      }
      console.error(`[posting] checking ${post.id}: ${errorMessage(err)}`);
    }
  }
}
