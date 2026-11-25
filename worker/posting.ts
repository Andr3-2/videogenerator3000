// The scheduler: sends each post to Buffer when it's due, then follows it until Buffer says sent or failed.
// It runs on a timer in the worker. Posts are rows in `posts`, so the calendar is simply a view of that table.
import { and, asc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { db, schema } from "../src/db";
import { BufferKeyError, BufferMutationError, BufferRateLimit, fetchPost, sendVideoPost } from "../src/lib/buffer";
import { publicBaseUrl, signedVideoPath } from "../src/lib/media-link";
import { PLATFORM_NAME, withPostingDefaults, type PostingDefaults } from "../src/lib/posting";
import { getSetting } from "../src/lib/settings";

/** A post that couldn't go out within this long (PC off, tunnel down) is marked missed instead of sent late. */
const MISSED_AFTER_MS = 12 * 3600_000;
/** Check each sent post with Buffer at most this often, and only a few per round (free plan: 150 requests / 15 min). */
const CHECK_EVERY_MS = Number(process.env.POSTING_CHECK_MS) || 2 * 60_000;
const CHECKS_PER_ROUND = 2;
const SENDS_PER_ROUND = 3;

let pausedUntil = 0; // after Buffer's rate limit
const lastChecked = new Map<string, number>();

const setPost = (id: string, values: Partial<typeof schema.posts.$inferInsert>) => db.update(schema.posts).set(values).where(eq(schema.posts.id, id));

/** On start: posts that were being handed to Buffer when the worker stopped go back in line. */
export async function recoverPosts() {
  await db
    .update(schema.posts)
    .set({ status: "scheduled" })
    .where(and(eq(schema.posts.status, "sending"), isNull(schema.posts.bufferPostId)));
}

export async function postingRound(now = new Date()) {
  if (Date.now() < pausedUntil) return;
  await sendDue(now);
  await followSent();
}

async function sendDue(now: Date) {
  const due = await db
    .select()
    .from(schema.posts)
    .where(and(eq(schema.posts.status, "scheduled"), lte(schema.posts.scheduledAt, now)))
    .orderBy(asc(schema.posts.scheduledAt))
    .limit(SENDS_PER_ROUND);
  if (!due.length) return;
  const defaults = withPostingDefaults(await getSetting<Partial<PostingDefaults>>("posting.defaults"));
  const base = await publicBaseUrl();

  for (const post of due) {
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
      await fail(`No ${PLATFORM_NAME[post.platform]} channel is chosen in Settings → Buffer.`);
      continue;
    }
    if (!base) {
      // Not fatal: the tunnel may still be starting. It tries again next round, until the post counts as missed.
      await later("Waiting for the public video link (the cloudflared tunnel isn't running).");
      continue;
    }

    try {
      const bufferPostId = await sendVideoPost({
        channelId,
        platform: post.platform,
        text: post.text ?? "",
        title: post.title,
        videoUrl: base + (await signedVideoPath(video.id)),
      });
      await setPost(post.id, { bufferPostId, error: null });
      lastChecked.set(post.id, Date.now()); // give Buffer a moment before the first check
      console.log(`[posting] ${post.id} handed to Buffer as ${bufferPostId} (${post.platform})`);
    } catch (err) {
      if (err instanceof BufferRateLimit) {
        pausedUntil = Date.now() + err.retryAfterS * 1000;
        await later(err.message);
        return;
      }
      if (err instanceof BufferKeyError || err instanceof BufferMutationError) await fail(err.message);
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
  const toCheck = sending.filter((p) => now - (lastChecked.get(p.id) ?? 0) >= CHECK_EVERY_MS).slice(0, CHECKS_PER_ROUND);
  for (const post of toCheck) {
    lastChecked.set(post.id, now);
    try {
      const b = await fetchPost(post.bufferPostId!);
      if (!b) {
        await setPost(post.id, { status: "failed", error: "Buffer no longer has this post (was it deleted in Buffer?)." });
      } else if (b.status === "sent") {
        await setPost(post.id, { status: "sent", sentAt: b.sentAt ? new Date(b.sentAt) : new Date(), publicUrl: b.externalLink, error: null });
        lastChecked.delete(post.id);
        console.log(`[posting] ${post.id} is live${b.externalLink ? `: ${b.externalLink}` : ""}`);
      } else if (b.status === "error") {
        await setPost(post.id, { status: "failed", error: b.error ?? "Buffer couldn't publish it." });
        lastChecked.delete(post.id);
      }
    } catch (err) {
      if (err instanceof BufferRateLimit) {
        pausedUntil = Date.now() + err.retryAfterS * 1000;
        return;
      }
      console.error(`[posting] checking ${post.id}: ${err instanceof Error ? err.message : err}`);
    }
  }
}
