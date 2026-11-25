// The Node worker: renders videos with Remotion, processes library clips, and (from step 6) sends posts to Buffer.
import { Worker } from "bullmq";
import { eq } from "drizzle-orm";
import IORedis from "ioredis";
import { db, schema } from "../src/db";
import { processClip, scanWatchedFolder, updateYtDlp } from "./clips";
import { RenderCancelled, renderVideo } from "./render";

const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });

const render = new Worker(
  "render",
  async (job) => {
    const { videoId } = job.data as { videoId: string };
    const setVideo = (values: Partial<typeof schema.videos.$inferInsert>) =>
      db.update(schema.videos).set(values).where(eq(schema.videos.id, videoId));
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
    const setClip = (values: Partial<typeof schema.clips.$inferInsert>) =>
      db.update(schema.clips).set(values).where(eq(schema.clips.id, clipId));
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

const publish = new Worker(
  "publish",
  async (job) => {
    throw new Error(`Posting is not built yet (job ${job.id}). It arrives in build step 6.`);
  },
  { connection, concurrency: 1 },
);

for (const w of [render, clips, publish]) {
  w.on("failed", (job, err) => console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`));
}

// The watched folder is checked every 30 seconds for new clips.
const watchTimer = setInterval(() => scanWatchedFolder().catch((err) => console.error(`[watch] ${err.message}`)), 30_000);
scanWatchedFolder().catch((err) => console.error(`[watch] ${err.message}`));
updateYtDlp();

console.log("Node worker started: waiting for render, clip and publish jobs.");

async function shutdown() {
  clearInterval(watchTimer);
  await Promise.all([render.close(), clips.close(), publish.close()]);
  await connection.quit();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
