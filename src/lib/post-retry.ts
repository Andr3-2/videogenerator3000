// When to try a post again after it couldn't be handed to Buffer (upload failed, the public link didn't answer, video
// hosting not set up, Buffer unreachable). Each try uploads the video, so tries back off instead of running every
// round: 1 min, 5 min, 15 min, then every 30 min, until the post counts as missed.

/** A post that couldn't go out within this long of its time (PC off, video hosting not reachable) is marked missed instead of sent late. */
export const MISSED_AFTER_MS = 12 * 3600_000;

/** The wait after the 1st, 2nd, 3rd failed try; every later one waits the last. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000] as const;

/** Whether a post due at `scheduledAt` is too late to send at `now`. */
export const isMissed = (scheduledAt: Date, now: Date) => now.getTime() - scheduledAt.getTime() > MISSED_AFTER_MS;

/**
 * When to try again after failed try number `tries` (1 for the first) at `now`. Never later than the missed limit, so
 * the round that comes after the limit marks it missed instead of the post waiting on past it.
 */
export function nextTry(tries: number, now: Date, scheduledAt: Date): Date {
  const delay = RETRY_DELAYS_MS[Math.min(Math.max(tries, 1), RETRY_DELAYS_MS.length) - 1];
  return new Date(Math.min(now.getTime() + delay, scheduledAt.getTime() + MISSED_AFTER_MS));
}
