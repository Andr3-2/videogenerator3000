// The Node worker: renders videos with Remotion and sends posts to Buffer.
// Build step 1 only starts it; the render and publish jobs arrive in later steps.
import { Worker } from "bullmq";
import IORedis from "ioredis";

const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });

const render = new Worker(
  "render",
  async (job) => {
    throw new Error(`Rendering is not built yet (job ${job.id}). It arrives in build step 2.`);
  },
  { connection, concurrency: 1 },
);

const publish = new Worker(
  "publish",
  async (job) => {
    throw new Error(`Posting is not built yet (job ${job.id}). It arrives in build step 6.`);
  },
  { connection, concurrency: 1 },
);

for (const w of [render, publish]) {
  w.on("failed", (job, err) => console.error(`[${w.name}] job ${job?.id} failed: ${err.message}`));
}

console.log("Node worker started: waiting for render and publish jobs.");

async function shutdown() {
  await Promise.all([render.close(), publish.close()]);
  await connection.quit();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
