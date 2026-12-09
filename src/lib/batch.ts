// The batch generator: turns one set of choices into N different videos.
import { planCuts, seeded, sourceOf, type ClipCut, type Pacing, type PoolClip } from "@/lib/cut-plan";

export const BATCH_SIZES = [5, 10, 15, 20] as const;
export type BatchSize = (typeof BATCH_SIZES)[number];

export type BatchVideo = { captionStyleId: string; cuts: ClipCut[]; part: number };
export type BatchPart = { durationMs: number; downbeatsMs: number[] };

/**
 * Plan `size` videos. They take the parts in turn (with 2 parts, videos 1, 3, 5… use the first), each gets its own
 * shuffle of clips cut on its part's beats, and the caption styles are shared out evenly in a shuffled order.
 * Videos start on different clips while there are clips to go round.
 */
export function planBatch({
  size,
  styleIds,
  parts,
  pool,
  pacing,
  seed = Date.now(),
}: {
  size: number;
  styleIds: string[];
  parts: BatchPart[];
  pool: PoolClip[];
  pacing: Pacing;
  seed?: number;
}): BatchVideo[] {
  const random = seeded(seed);
  const shuffle = <T,>(list: T[]) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  // Styles: every style used as evenly as possible, in a shuffled order.
  const styles: string[] = [];
  while (styles.length < size) styles.push(...shuffle(styleIds));
  // Opening clips: shuffled rounds of the sources, a different clip of each source every round, so neighbours in the
  // batch don't open alike and a source with many clips doesn't open most of them.
  const usable = pool.filter((c) => (c.durationMs ?? 0) >= 500);
  const bySource = new Map<string, string[]>();
  for (const c of shuffle(usable)) bySource.set(sourceOf(c), [...(bySource.get(sourceOf(c)) ?? []), c.id]);
  const openers: string[] = [];
  for (let round = 0; usable.length && openers.length < size; round++) {
    for (const ids of shuffle([...bySource.values()])) openers.push(ids[round % ids.length]);
  }

  return Array.from({ length: size }, (_, i) => {
    const part = i % parts.length;
    const { durationMs, downbeatsMs } = parts[part];
    return { part, captionStyleId: styles[i], cuts: planCuts(durationMs, downbeatsMs, pool, random, { pacing, firstClipId: openers[i] }) };
  });
}
