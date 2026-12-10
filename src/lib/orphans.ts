/**
 * The ids waiting in line (in their order) that no job in the queue will start: their job was lost, e.g. BullMQ gave
 * up on it when the worker stopped mid-way. Job data can be missing on a job that was removed meanwhile.
 */
export function orphans(waiting: string[], jobIds: (string | undefined)[]): string[] {
  const queued = new Set(jobIds.filter(Boolean));
  return waiting.filter((id) => !queued.has(id));
}
