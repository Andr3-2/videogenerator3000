// "The disk is full" shows up in many forms (Node's ENOSPC, ffmpeg's "No space left on device", yt-dlp's
// "[Errno 28]"). Jobs turn any of them into one plain message, so a full disk doesn't look like a vague failure.
import { statfs } from "node:fs/promises";

const DISK_FULL = /ENOSPC|no space left|errno 28|disk (is )?full|not enough (disk )?space/i;
const LOW_BYTES = 1024 ** 3; // under 1 GB free, a failed download or render is almost certainly the disk

export const DISK_FULL_MESSAGE =
  "The disk is full. Free some space on this PC (or in Docker Desktop's disk), then press Try again.";

export function looksLikeDiskFull(err: unknown) {
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  return code === "ENOSPC" || DISK_FULL.test(message);
}

/** The message to store for a failed job: the disk-full one when the error or the free space points to it. */
export async function failureMessage(err: unknown, dir: string) {
  if (looksLikeDiskFull(err)) return DISK_FULL_MESSAGE;
  try {
    const s = await statfs(dir);
    if (s.bavail * s.bsize < LOW_BYTES) return DISK_FULL_MESSAGE;
  } catch {
    // can't tell; keep the job's own message
  }
  return err instanceof Error ? err.message.split("\n")[0].slice(0, 300) : String(err);
}
