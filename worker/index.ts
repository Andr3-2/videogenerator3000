// The Node worker: renders videos with Remotion, processes library clips, and (from step 6) sends posts to Buffer.
import { Worker } from "bullmq";
import { eq } from "drizzle-orm";
import IORedis from "ioredis";
import { db, schema } from "../src/db";
import { processClip, scanWatchedFolder, updateYtDlp } from "./clips";
import { ensureBands } from "../src/lib/bands";
import { syncAllBands } from "../src/lib/metrics";
import { convertImportsToSources } from "../src/lib/clip-sources";
import { postingRound, recoverPosts, sweepHosted } from "./posting";
import { RenderCancelled, renderVideo } from "./render";

const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });

const render = new Worker(
  "render",
  async (job) => {
    const { videoId } = job.data as { videoId: string };
    const setVideo = (values: Partial<typeof schema.videos.$inferInsert>) => db.update(schema.videos).set(values).where(eq(schema.videos.id, videoId));
    // Deleted while waiting in line (e.g. "Delete the rest" on a batch): nothing to do.
    const exists = await db.query.videos.findFirst({ where: eq(schema.videos.id, videoId), columns: { id: true } });
    if (!exists) return;
    await setVideo({ status: "running", progress: 0, error: null });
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
        console.log(`[render] ${videoId} cancelled`);
        return; // its video is gone; nothing to record
      }
      const message = err instanceof Error ? err.message.split("\n")[0].slice(0, 300) : String(err);
      await setVideo({ status: "failed", error: message });
      throw err;
    }
  },
  // One render at a time: each one already uses several CPU cores.
  { connection, concurrency: 1, lockDuration: 600_000 },
);

const clips = new Worker(
  "clips",
  async (job) => {
    const { clipId } = job.data as { clipId: string };
    const setClip = (values: Partial<typeof schema.clips.$inferInsert>) => db.update(schema.clips).set(values).where(eq(schema.clips.id, clipId));
    await setClip({ status: "running", progress: 0, error: null });
    let last = 0;
    try {
      await processClip(clipId, (p) => {
        if (p - last >= 0.03) {
          last = p;
          setClip({ progress: p }).catch(() => undefined);
        }
      });
      console.log(`[clips] ${clipId} ready`);
    } catch (err) {
      const message = err instanceof Error ? err.message.split("\n")[0].slice(0, 300) : String(err);
      await setClip({ status: "failed", error: message });
      throw err;
    }
  },
  // Separate from renders, so a new clip doesn't wait for a long render. One at a time keeps the PC usable.
  { connection, concurrency: 1, lockDuration: 300_000 },
);

for (const w of [render, clips]) {
  w.on("failed", (job, err) => console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`));
}

// The watched folder is checked every 30 seconds for new clips.
const watchTimer = setInterval(() => scanWatchedFolder().catch((err) => console.error(`[watch] ${err.message}`)), 30_000);
scanWatchedFolder().catch((err) => console.error(`[watch] ${err.message}`));
updateYtDlp();

// Posting: the scheduler, every 30 seconds. Videos reach Buffer through video hosting (.env, MEDIA_S3_*), so nothing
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
