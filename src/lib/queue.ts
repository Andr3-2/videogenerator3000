import { Queue } from "bullmq";
import IORedis from "ioredis";

// Queue names are shared with the workers: keep them in step with worker/index.ts and analyzer/main.py.
export const QUEUES = { analysis: "analysis", render: "render", clips: "clips" } as const;

export type AnalysisJob =
  | { songId: string; kind: "transcribe" | "analyze"; token: string; /** Analyse: each line's time from a lyrics file, instead of listening for the words. */ lineTimes?: { startMs: number; endMs: number }[] }
  // The timing editor's "Re-align this line": one line, within the stretch the user chose.
  | { songId: string; kind: "realign"; lineIndex: number; startMs: number; endMs: number };
export type RenderJob = { videoId: string };
export type ClipJob = { clipId: string };

const globalForQueue = globalThis as unknown as { redis?: IORedis; analysis?: Queue<AnalysisJob>; render?: Queue<RenderJob>; clips?: Queue<ClipJob> };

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

export function renderQueue() {
  if (!globalForQueue.render) {
    globalForQueue.render = new Queue<RenderJob>(QUEUES.render, { connection: redis() });
  }
  return globalForQueue.render;
}

export async function enqueueRender(job: RenderJob) {
  await renderQueue().add("render", job, {
    jobId: `render-${job.videoId}-${Date.now()}`,
    attempts: 1,
    removeOnComplete: 100,
    removeOnFail: 100,
  });
}

export function clipQueue() {
  if (!globalForQueue.clips) {
    globalForQueue.clips = new Queue<ClipJob>(QUEUES.clips, { connection: redis() });
  }
  return globalForQueue.clips;
}

/** Download (stock clips) and convert a clip to 1080 x 1920 on the worker. */
export async function enqueueClip(job: ClipJob) {
  await clipQueue().add("clip", job, {
    jobId: `clip-${job.clipId}-${Date.now()}`,
    attempts: 2,
    backoff: { type: "fixed", delay: 5000 },
    removeOnComplete: 200,
    removeOnFail: 200,
  });
}
