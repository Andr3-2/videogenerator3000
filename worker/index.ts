// The Node worker: renders videos with Remotion, processes library clips, and (from step 6) sends posts to Buffer.
import { Worker } from "bullmq";
import { and, asc, eq, inArray } from "drizzle-orm";
import IORedis from "ioredis";
import { db, schema } from "../src/db";
import { ClipStopped, processClip, scanWatchedFolder, updateYtDlp } from "./clips";
import { removeDownloadLeftovers } from "../src/lib/clip-files";
import { stopReason } from "../src/lib/download-control";
import { ensureBands } from "../src/lib/bands";
import { failureMessage } from "../src/lib/disk-space";
import { DATA_DIR, dirs } from "../src/lib/storage";
import { rm } from "node:fs/promises";
import path from "node:path";
import { syncAllBands } from "../src/lib/metrics";
import { convertImportsToSources } from "../src/lib/clip-sources";
import { postingRound, recoverPosts, sweepHosted } from "./posting";
import { RenderCancelled, renderVideo } from "./render";
import { clipQueue, enqueueClip, enqueueRender, renderQueue } from "../src/lib/queue";
import { orphans } from "../src/lib/orphans";

const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });

const render = new Worker(
  "render",
  async (job) => {
    const { videoId } = job.data as { videoId: string };
    const setVideo = (values: Partial<typeof schema.videos.$inferInsert>) => db.update(schema.videos).set(values).where(eq(schema.videos.id, videoId));
    // Only a video still waiting starts: one deleted ("Cancel batch") or paused while in line is skipped.
    const [claimed] = await db
      .update(schema.videos)
      .set({ status: "running", progress: 0, error: null })
      .where(and(eq(schema.videos.id, videoId), eq(schema.videos.status, "queued")))
      .returning({ id: schema.videos.id });
    if (!claimed) return;
    console.log(`[render] ${videoId} started`);
    let last = 0;
    try {
      const filePath = await renderVideo(videoId, (p) => {
        // Write progress at most every 3%, so the database isn't flooded.
        if (p - last >= 0.03 || p === 1) {
          last = p;
          setVideo({ progress: p }).catch(() => undefined);
        }
      });
      await setVideo({ status: "done", progress: 1, filePath });
      console.log(`[render] ${videoId} done: ${filePath}`);
    } catch (err) {
      if (err instanceof RenderCancelled) {
        // Deleted or stopped: the page already recorded it. Paused: it starts over when resumed (a render can't carry
        // on halfway).
        if (err.reason === "paused") await setVideo({ progress: 0 });
        console.log(`[render] ${videoId} ${err.reason}`);
        return;
      }
      const retrying = job.attemptsMade + 1 < (job.opts.attempts ?? 1);
      await setVideo({ status: retrying ? "queued" : "failed", error: await failureMessage(err, DATA_DIR) });
      throw err;
    }
  },
  // One render at a time: each one already uses several CPU cores.
  { connection, concurrency: 1, lockDuration: 600_000, autorun: false },
);

const clips = new Worker(
  "clips",
  async (job) => {
    const { clipId } = job.data as { clipId: string };
    const setClip = (values: Partial<typeof schema.clips.$inferInsert>) => db.update(schema.clips).set(values).where(eq(schema.clips.id, clipId));
    // Only a clip still waiting starts: one paused, stopped or deleted while in line stays as it is (and a second job
    // for the same clip, e.g. from Resume, finds it already running or done). A resumed download keeps its progress,
    // since yt-dlp carries on from where it was.
    const [claimed] = await db
      .update(schema.clips)
      .set({ status: "running", error: null })
      .where(and(eq(schema.clips.id, clipId), eq(schema.clips.status, "queued")))
      .returning({ progress: schema.clips.progress });
    if (!claimed) return;
    let last = claimed.progress;

    // Every second, check whether it was paused, stopped or deleted from its page.
    const stop = new AbortController();
    let reason: ReturnType<typeof stopReason> = null;
    const watch = setInterval(async () => {
      const row = await db.query.clips.findFirst({ where: eq(schema.clips.id, clipId), columns: { status: true } }).catch(() => ({ status: "running" as const }));
      reason = stopReason(row);
      if (reason) stop.abort();
    }, 1000);
    try {
      await processClip(
        clipId,
        (p) => {
          if (p - last >= 0.03 && !reason) {
            last = p;
            setClip({ progress: p }).catch(() => undefined);
          }
        },
        stop.signal,
      );
      console.log(`[clips] ${clipId} ready`);
    } catch (err) {
      if (err instanceof ClipStopped) {
        // The page already set the status. Pausing keeps a half-finished download to carry on from; a conversion
        // starts over either way.
        await rm(path.join(dirs.clips, `${clipId}.mp4.part.mp4`), { force: true });
        if (reason !== "paused") await removeDownloadLeftovers(clipId);
        console.log(`[clips] ${clipId} ${reason ?? "stopped"}`);
        return; // not a failure: no retry
      }
      // A failure BullMQ tries again stays "queued", so the next try can start it.
      const retrying = job.attemptsMade + 1 < (job.opts.attempts ?? 1);
      await setClip({ status: retrying ? "queued" : "failed", error: await failureMessage(err, DATA_DIR) });
      throw err;
    } finally {
      clearInterval(watch);
    }
  },
  // Separate from renders, so a new clip doesn't wait for a long render. One at a time keeps the PC usable.
  { connection, concurrency: 1, lockDuration: 300_000, autorun: false },
);

for (const w of [render, clips]) {
  w.on("failed", (job, err) => {
    console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`);
    // A job BullMQ gave up on without running it to the end (it stalled: the worker stopped mid-way more than once)
    // never reached the handler above, so its video or clip would wait forever: mark it failed, so Try again works.
    if (job && /stalled/i.test(err.message)) markStalled(w.name, job.data).catch((e) => console.error(`[${w.name}] ${e.message}`));
  });
}

async function markStalled(queue: string, data: { videoId?: string; clipId?: string }) {
  const error = "It stopped when the worker restarted. Try again.";
  const waiting = inArray(schema.videos.status, ["queued", "running"]);
  if (queue === "render" && data.videoId)
    await db.update(schema.videos).set({ status: "failed", error }).where(and(eq(schema.videos.id, data.videoId), waiting));
  if (queue === "clips" && data.clipId)
    await db
      .update(schema.clips)
      .set({ status: "failed", error })
      .where(and(eq(schema.clips.id, data.clipId), inArray(schema.clips.status, ["queued", "running"])));
}

// Work that was running when the worker last stopped goes back in line: its job is handed out again, and only a
// waiting clip or video is started (see above). A waiting one whose job was lost (BullMQ dropped it) gets a new job.
Promise.all([
  db.update(schema.clips).set({ status: "queued" }).where(eq(schema.clips.status, "running")),
  db.update(schema.videos).set({ status: "queued" }).where(eq(schema.videos.status, "running")),
])
  .then(requeueOrphans)
  .catch((err) => console.error(`[worker] ${err.message}`))
  .finally(() => {
    render.run();
    clips.run();
  });

/** Videos and clips waiting in line with no job in the queue to start them get one. */
async function requeueOrphans() {
  const live = ["waiting", "active", "delayed", "prioritized", "waiting-children"] as const;
  const [videoJobs, clipJobs, videos, clipRows] = await Promise.all([
    renderQueue().getJobs([...live]),
    clipQueue().getJobs([...live]),
    db.select({ id: schema.videos.id }).from(schema.videos).where(eq(schema.videos.status, "queued")).orderBy(asc(schema.videos.createdAt), asc(schema.videos.index)),
    db.select({ id: schema.clips.id }).from(schema.clips).where(eq(schema.clips.status, "queued")).orderBy(asc(schema.clips.createdAt)),
  ]);
  const lostVideos = orphans(videos.map((v) => v.id), videoJobs.map((j) => j?.data?.videoId));
  const lostClips = orphans(clipRows.map((c) => c.id), clipJobs.map((j) => j?.data?.clipId));
  for (const videoId of lostVideos) await enqueueRender({ videoId });
  for (const clipId of lostClips) await enqueueClip({ clipId });
  if (lostVideos.length + lostClips.length) console.log(`[worker] back in line: ${lostVideos.length} render(s), ${lostClips.length} clip(s)`);
}

// The watched folder is checked every 30 seconds for new clips.
const watchTimer = setInterval(() => scanWatchedFolder().catch((err) => console.error(`[watch] ${err.message}`)), 30_000);
scanWatchedFolder().catch((err) => console.error(`[watch] ${err.message}`));
updateYtDlp();

// Posting: the scheduler, every 30 seconds. Videos reach Buffer through video hosting (Settings → Video hosting), so nothing
// on this PC is reachable from the internet.
let posting = false;
const postingTimer = setInterval(
  async () => {
    if (posting) return; // a slow round (Buffer taking its time) doesn't overlap the next
    posting = true;
    try {
      await postingRound();
    } catch (err) {
      console.error(`[posting] ${err instanceof Error ? err.message : err}`);
    } finally {
      posting = false;
    }
  },
  Number(process.env.POSTING_ROUND_MS) || 30_000,
);
// Leftover uploads in video hosting (a delete that failed, the worker stopped mid-post): cleared every hour.
const sweepTimer = setInterval(() => sweepHosted().catch((err) => console.error(`[posting] sweep: ${err.message}`)), 3600_000);

// Upgrading from before bands: the first band takes the existing songs, posts and Buffer settings (src/lib/bands.ts).
// If the web app hasn't added the new columns yet, the posting round tries again on its next turn.
ensureBands()
  .then(recoverPosts)
  .catch((err) => console.error(`[bands] ${err.message}`));

// Imported videos are sources now: the ones imported before become sources holding their clip (src/lib/clip-sources.ts).
convertImportsToSources()
  .then((n) => n && console.log(`[clips] ${n} imported video${n === 1 ? "" : "s"} turned into sources`))
  .catch((err) => console.error(`[clips] ${err.message}`));

// Numbers for the dashboard: Buffer refreshes them daily, so every 6 hours is plenty (and the first 2 minutes in).
// Band by band, each with its own Buffer key.
const syncNumbers = () =>
  syncAllBands()
    .then((all) => {
      for (const { band, result: r } of all)
        console.log(`[metrics] ${band}: ${r.withNumbers}/${r.posts} posts have numbers (${r.requests} requests)${r.error ? `: ${r.error}` : ""}`);
    })
    .catch((err) => console.error(`[metrics] ${err.message}`));
const metricsTimer = setInterval(syncNumbers, Number(process.env.METRICS_SYNC_MS) || 6 * 3600_000);
const firstSync = setTimeout(syncNumbers, 2 * 60_000);

console.log("Node worker started: renders, clips, the watched folder and posting.");

async function shutdown() {
  clearInterval(watchTimer);
  clearInterval(postingTimer);
  clearInterval(metricsTimer);
  clearInterval(sweepTimer);
  clearTimeout(firstSync);
  await Promise.all([render.close(), clips.close()]);
  await connection.quit();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
