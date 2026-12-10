/**
 * The previous value when `next` is the same data (compared as JSON), else `next`. For state refreshed by polling:
 * `setRows((prev) => keepIfSame(prev, fresh))` leaves the state as it was when nothing changed, so React skips the
 * redraw of a whole list every few seconds.
 */
export function keepIfSame<T>(prev: T, next: T): T {
  if (prev === next) return prev;
  if (prev === null || prev === undefined || next === null || next === undefined) return next;
  try {
    return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
  } catch {
    return next;
  }
}
