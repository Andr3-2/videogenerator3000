// The scheduler: sends each post to Buffer when it's due, then follows it until Buffer says sent or failed.
// It runs on a timer in the worker. Posts are rows in `posts`, so the calendar is simply a view of that table.
// Each post goes out through its band's own Buffer account (key and channels); an archived band's posts wait.
import { and, asc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { db, schema } from "../src/db";
import { BufferKeyError, BufferMutationError, BufferRateLimit, fetchPost, sendVideoPost } from "../src/lib/buffer";
import { PLATFORM_NAME, withPostingDefaults, type PostingDefaults } from "../src/lib/posting";
import { getBandSetting, listBands } from "../src/lib/bands";
import { safeDataPath } from "../src/lib/storage";
import { checkVideoLink, deleteObject, getHosting, listObjects, PREFIX, uploadVideo, type Hosting } from "../src/lib/video-hosting";

/** A post that couldn't go out within this long (PC off, video hosting not reachable) is marked missed instead of sent late. */
const MISSED_AFTER_MS = 12 * 3600_000;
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

/** Buffer's error, plus what to do when it's about downloading the video (the tunnel). */
const explain = (message: string) =>
  /could not be read|video.*url|url.*video/i.test(message)
    ? `${message} Buffer couldn't download the video from its link. Check Settings → Video hosting, then Try again.`
    : message;

const setPost = (id: string, values: Partial<typeof schema.posts.$inferInsert>) => db.update(schema.posts).set(values).where(eq(schema.posts.id, id));

/** Delete a post's uploaded copy (once Buffer has it live, or when sending didn't happen). Never fatal: the sweep catches leftovers. */
async function dropHosted(hosting: Hosting | null, postId: string, key: string | null) {
  if (!key) return;
  if (hosting) {
    try {
      await deleteObject(hosting, key);
    } catch (err) {
      console.warn(`[posting] ${postId}: couldn't delete ${key} from video hosting (${err instanceof Error ? err.message : err}); the sweep will retry.`);
      return;
    }
  }
  await setPost(postId, { hostedKey: null });
}

/** Uploads are kept this long at most, in case one was never cleaned up (worker stopped, delete failed). */
const HOSTED_MAX_MS = 24 * 3600_000;

/**
 * Remove leftovers from video hosting: files under vg3000/ older than a day that no post still waiting on Buffer uses.
 * The worker runs it every hour.
 */
export async function sweepHosted(now = Date.now()) {
  const hosting = await getHosting();
  if (!hosting) return;
  const inUse = new Set(
    (
      await db
        .select({ key: schema.posts.hostedKey })
        .from(schema.posts)
        .where(and(eq(schema.posts.status, "sending"), isNotNull(schema.posts.hostedKey)))
    ).map((r) => r.key),
  );
  let removed = 0;
  for (const o of await listObjects(hosting)) {
    if (!o.key.startsWith(PREFIX) || inUse.has(o.key) || now - o.uploadedAt.getTime() < HOSTED_MAX_MS) continue;
    await deleteObject(hosting, o.key);
    removed++;
  }
  if (removed) console.log(`[posting] removed ${removed} old upload${removed === 1 ? "" : "s"} from video hosting`);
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
      .where(and(eq(schema.posts.status, "scheduled"), lte(schema.posts.scheduledAt, now)))
      .orderBy(asc(schema.posts.scheduledAt))
      .limit(50)
  )
    .filter((p) => p.bandId && active.has(p.bandId) && !paused(p.bandId))
    .slice(0, SENDS_PER_ROUND);
  if (!due.length) return;
  // Videos reach Buffer through video hosting (.env, MEDIA_S3_*): uploaded just before each post, deleted once it's live.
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
      .set({ status: "sending", error: null })
      .where(and(eq(schema.posts.id, post.id), eq(schema.posts.status, "scheduled")))
      .returning();
    if (!claimed) continue;
    const fail = (error: string) => setPost(post.id, { status: "failed", error });
    const later = (error: string) => setPost(post.id, { status: "scheduled", error });

    if (now.getTime() - post.scheduledAt.getTime() > MISSED_AFTER_MS) {
      await fail(`Missed: it was due ${post.scheduledAt.toLocaleString("en-GB")} but the app wasn't running then. Pick a new time.`);
      continue;
    }
    const video = post.videoId ? await db.query.videos.findFirst({ where: eq(schema.videos.id, post.videoId), columns: { id: true, filePath: true } }) : null;
    if (!video?.filePath) {
      await fail("The video was deleted or isn't rendered, so there's nothing to post.");
      continue;
    }
    const channelId = defaults[post.platform].channelId;
    if (!channelId) {
      await fail(`No ${PLATFORM_NAME[post.platform]} channel is chosen for this band in Settings → Buffer.`);
      continue;
    }
    if (!hosting) {
      // Not fatal: the post waits until video hosting is set up, until it counts as missed.
      await later("Waiting for video hosting: fill in the MEDIA_S3_ variables in .env (see Settings → Video hosting), then restart web and worker.");
      continue;
    }
    let videoUrl: string;
    let hostedKey: string;
    try {
      const up = await uploadVideo(hosting, video.id, safeDataPath(video.filePath));
      videoUrl = up.url;
      hostedKey = up.key;
      await setPost(post.id, { hostedKey });
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      await later(`Couldn't upload the video to video hosting (${why}); trying again. Check Settings → Video hosting.`);
      console.warn(`[posting] ${post.id}: upload: ${why}`);
      continue;
    }
    // Buffer reads the video from this link when the post is created, and fails the post if it can't.
    // So check it first: if it doesn't answer, the post waits for the next round instead (until it's missed).
    const unreachable = await checkVideoLink(videoUrl);
    if (unreachable) {
      await dropHosted(hosting, post.id, hostedKey);
      await later(`Waiting for the public video link: ${unreachable}. Check MEDIA_S3_PUBLIC_URL in Settings → Video hosting.`);
      console.warn(`[posting] ${post.id}: ${unreachable} (${videoUrl.split("/").slice(0, 3).join("/")})`);
      continue;
    }

    try {
      const bufferPostId = await sendVideoPost(
        {
          channelId,
          platform: post.platform,
          text: post.text ?? "",
          title: post.title,
          videoUrl,
        },
        key,
      );
      await setPost(post.id, { bufferPostId, error: null });
      lastChecked.set(post.id, Date.now()); // give Buffer a moment before the first check
      console.log(`[posting] ${post.id} handed to Buffer as ${bufferPostId} (${post.platform})`);
    } catch (err) {
      await dropHosted(hosting, post.id, hostedKey);
      if (err instanceof BufferRateLimit) {
        pausedUntil.set(bandId, Date.now() + err.retryAfterS * 1000);
        await later(err.message);
        continue;
      }
      if (err instanceof BufferKeyError || err instanceof BufferMutationError) await fail(explain(err.message));
      else await later(`Couldn't reach Buffer (${err instanceof Error ? err.message : err}); trying again.`);
      console.error(`[posting] ${post.id}: ${err instanceof Error ? err.message : err}`);
    }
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
  const hosting = toCheck.some((p) => p.hostedKey) ? await getHosting() : null;
  for (const post of toCheck) {
    lastChecked.set(post.id, now);
    const bandId = post.bandId!;
    if (!keys.has(bandId)) keys.set(bandId, await getBandSetting(bandId, "buffer.key"));
    try {
      const b = await fetchPost(post.bufferPostId!, keys.get(bandId)!);
      if (!b) {
        await setPost(post.id, { status: "failed", error: "Buffer no longer has this post (was it deleted in Buffer?)." });
        await dropHosted(hosting, post.id, post.hostedKey);
      } else if (b.status === "sent") {
        await setPost(post.id, { status: "sent", sentAt: b.sentAt ? new Date(b.sentAt) : new Date(), publicUrl: b.externalLink, error: null });
        lastChecked.delete(post.id);
        await dropHosted(hosting, post.id, post.hostedKey);
        console.log(`[posting] ${post.id} is live${b.externalLink ? `: ${b.externalLink}` : ""}`);
      } else if (b.status === "error") {
        await setPost(post.id, { status: "failed", error: explain(b.error ?? "Buffer couldn't publish it.") });
        lastChecked.delete(post.id);
        await dropHosted(hosting, post.id, post.hostedKey);
      }
    } catch (err) {
      if (err instanceof BufferRateLimit) {
        pausedUntil.set(bandId, Date.now() + err.retryAfterS * 1000);
        continue;
      }
      console.error(`[posting] checking ${post.id}: ${err instanceof Error ? err.message : err}`);
    }
  }
}
