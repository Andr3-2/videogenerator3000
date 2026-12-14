// How many posts a channel takes in 24 hours. Buffer refuses one more with "The daily posting limit for this channel
// has been reached!" (status error) and the post was lost. Seen on YouTube in Dec 2026: 2 posts in any rolling 24 hours
// (a third failed, failed tries didn't count). So the worker holds a post until the window has room, and a post Buffer
// still refuses for the limit is moved to the next free time instead of failing.
import type { PlatformId } from "@/lib/platforms";

/** Posts per rolling 24 hours, per channel, where we know it. Other platforms learn it from Buffer's refusal. */
export const DAILY_LIMIT: Partial<Record<PlatformId, number>> = { youtube: 2 };

export const LIMIT_WINDOW_MS = 24 * 3600_000;
/** Room after the window opens, as Buffer's clock and ours differ by a little. */
export const LIMIT_MARGIN_MS = 10 * 60_000;

/** Whether Buffer refused a post for the channel's daily limit. */
export const isDailyLimitError = (message: string | null | undefined) => !!message && /daily (posting )?limit/i.test(message);

/**
 * When the channel next has room, given when its posts went out (or were handed over), or null when it has room now.
 * `limit` defaults to how many went out in the window, for a refusal on a platform whose limit we don't know.
 */
export function nextFreeTime(sent: Date[], now: Date, limit?: number): Date | null {
  const inWindow = sent.map((d) => d.getTime()).filter((t) => t > now.getTime() - LIMIT_WINDOW_MS).sort((a, b) => a - b);
  const max = limit ?? inWindow.length;
  if (inWindow.length < max) return null;
  // The oldest that must drop out so one more fits.
  const drop = inWindow[inWindow.length - max];
  if (drop === undefined) return new Date(now.getTime() + LIMIT_MARGIN_MS);
  return new Date(Math.max(drop + LIMIT_WINDOW_MS + LIMIT_MARGIN_MS, now.getTime() + LIMIT_MARGIN_MS));
}

const MOVED = "Moved from ";

export type TimedPost = { id: string; platform: PlatformId; at: Date };

/**
 * The posts that would be over their channel's limit, as the worker would find them: in time order, a post with
 * `limit` posts already in the 24 hours before it is over (and waits, so it doesn't take a place itself).
 */
export function overLimit(posts: TimedPost[]): TimedPost[] {
  const over: TimedPost[] = [];
  for (const [platform, limit] of Object.entries(DAILY_LIMIT) as [PlatformId, number][]) {
    const kept: number[] = [];
    for (const p of posts.filter((p) => p.platform === platform).sort((a, b) => a.at.getTime() - b.at.getTime())) {
      const t = p.at.getTime();
      if (kept.filter((k) => k > t - LIMIT_WINDOW_MS).length >= limit) over.push(p);
      else kept.push(t);
    }
  }
  return over;
}

/**
 * The posts a change makes over the limit: over with `changed` among `others`, but not with `others` alone. So a
 * warning names what this scheduling causes, not crowding that was already there.
 */
export function newlyOverLimit(others: TimedPost[], changed: TimedPost[]): TimedPost[] {
  const ids = new Set(changed.map((p) => p.id));
  const base = others.filter((p) => !ids.has(p.id));
  const before = new Set(overLimit(base).map((p) => p.id));
  return overLimit([...base, ...changed]).filter((p) => !before.has(p.id));
}

/** The note on a post moved for the limit. A post moved again keeps its first note, so it names the time that was planned. */
export function limitNote(platformName: string, from: Date, limit: number | undefined, previous?: string | null) {
  if (previous?.startsWith(MOVED)) return previous;
  const when = from.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const rule = limit ? `${platformName} takes ${limit} posts on this channel in 24 hours` : `${platformName}'s daily posting limit for this channel was reached`;
  return `${MOVED}${when}: ${rule}, so it goes out when there's room.`;
}
