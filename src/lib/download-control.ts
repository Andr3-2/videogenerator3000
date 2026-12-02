// Pausing, resuming and stopping a library download (a source's page). The page changes the clip's status; the worker
// watches it while it downloads and stops yt-dlp when it changes (worker/index.ts).

type Status = "queued" | "running" | "done" | "failed" | "paused";

export const STOPPED_MESSAGE = "You stopped the download.";
const STOPPED_CONVERSION = "You stopped the conversion.";

/** The error a stopped clip keeps: a download when its original isn't here yet, otherwise a conversion. */
export const stoppedMessage = (hasOriginal: boolean) => (hasOriginal ? STOPPED_CONVERSION : STOPPED_MESSAGE);
export const isStopped = (error: string | null | undefined) => error === STOPPED_MESSAGE || error === STOPPED_CONVERSION;

export const canPause = (status: Status) => status === "queued" || status === "running";
export const canStop = (status: Status) => status === "queued" || status === "running" || status === "paused";
/** Resume a paused download, or try a failed (or stopped) one again. */
export const canResume = (status: Status) => status === "paused" || status === "failed";

/**
 * Where a song goes back to when its analysis is stopped: before transcribing it had no lyrics (or unchecked ones);
 * a stopped analysis keeps the timings it had, if any.
 */
export function statusAfterStop(
  running: "transcribing" | "analysing",
  song: { hasLyrics: boolean; hasWords: boolean },
): "uploaded" | "awaiting_review" | "ready" {
  if (running === "analysing") return song.hasWords ? "ready" : "awaiting_review";
  return song.hasLyrics ? "awaiting_review" : "uploaded";
}

/**
 * Why a running clip job should stop, from its row as it is now: deleted, paused or stopped from its page.
 * null: keep going.
 */
export function stopReason(row: { status: Status } | undefined): "deleted" | "paused" | "stopped" | null {
  if (!row) return "deleted";
  if (row.status === "paused") return "paused";
  if (row.status === "failed") return "stopped";
  return null;
}
