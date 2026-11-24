import { Queue } from "bullmq";
import IORedis from "ioredis";

// Queue names are shared with the workers: keep them in step with worker/index.ts and analyzer/main.py.
export const QUEUES = { analysis: "analysis", render: "render", publish: "publish" } as const;

export type AnalysisJob = { songId: string; kind: "transcribe" | "analyze" };

const globalForQueue = globalThis as unknown as { redis?: IORedis; analysis?: Queue<AnalysisJob> };

export function redis() {
  if (!globalForQueue.redis) {
    globalForQueue.redis = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });
  }
  return globalForQueue.redis;
}

export function analysisQueue() {
  if (!globalForQueue.analysis) {
    globalForQueue.analysis = new Queue<AnalysisJob>(QUEUES.analysis, { connection: redis() });
  }
  return globalForQueue.analysis;
}

export async function enqueueAnalysis(job: AnalysisJob) {
  // The API routes refuse a second job while the song is already transcribing or analysing.
  await analysisQueue().add(job.kind, job, {
    jobId: `${job.kind}-${job.songId}-${Date.now()}`,
    attempts: 1,
    removeOnComplete: 100,
    removeOnFail: 100,
  });
}
