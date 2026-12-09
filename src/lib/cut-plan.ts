// Plans a video's cuts: where shots change (on the beat) and which clip plays in each.
// Shared by the preview (step-by-step) and the build, so the render matches what was previewed.

export type ClipCut = { clipId: string; fromMs: number; toMs: number; clipOffsetMs: number };
/** `sourceId`: the video the clip was cut from (its parent); clips without one are their own source. */
export type PoolClip = { id: string; durationMs: number | null; sourceId?: string | null };

/** A source comes back at most once in this many shots in a row, while there are enough sources to go round. */
export const SOURCE_WINDOW = 4;
export const sourceOf = (c: PoolClip) => c.sourceId ?? c.id;

export type Pacing = "steady" | "smart" | "energy";
/** How long shots aim to last: slow (about 6 s), medium (about 3 s) or fast (about 1.5 s, often every bar). */
export const PACING_MS: Record<Pacing, number> = { steady: 6000, smart: 3200, energy: 1600 };
const MIN_MS = 1200; // never shorter than this
const FALLBACK_MS = 3000; // when the song has no beat grid

/** Cut points (ms from the start of the part), on downbeats, grouping bars so shots last about the pacing's length. */
export function cutPoints(durationMs: number, downbeatsMs: number[], pacing: Pacing = "smart"): number[] {
  const TARGET_MS = PACING_MS[pacing];
  const fallback = Math.max(FALLBACK_MS * (TARGET_MS / PACING_MS.smart), MIN_MS);
  const inPart = downbeatsMs.filter((d) => d > MIN_MS && d < durationMs - MIN_MS);
  if (inPart.length < 2) {
    const points: number[] = [];
    for (let t = fallback; t < durationMs - MIN_MS; t += fallback) points.push(Math.round(t));
    return points;
  }
  const gaps = inPart.slice(1).map((d, i) => d - inPart[i]).sort((a, b) => a - b);
  const bar = gaps[Math.floor(gaps.length / 2)] || FALLBACK_MS;
  const every = Math.max(1, Math.round(TARGET_MS / bar));
  const points: number[] = [];
  let last = 0;
  // Start from the first downbeat so the first cut lands on a bar line.
  for (let i = 0; i < inPart.length; i++) {
    const d = inPart[i];
    if (i % every !== 0) continue;
    if (d - last < MIN_MS) continue;
    points.push(d);
    last = d;
  }
  return points.filter((p) => durationMs - p >= MIN_MS);
}

/**
 * Pick a clip for every shot, never the same clip twice in a row, long enough if possible.
 * Sources are shared out evenly, not by how many clips they have (a source with 30 clips doesn't crowd out one with 3):
 * pick the least-used source among those not seen in the last `SOURCE_WINDOW - 1` shots, then an unused clip from it.
 * With fewer sources than that, the window shrinks so the same source may follow itself only when it must.
 * `firstClipId` opens the video with that clip (batches use it so their videos start differently).
 */
export function planCuts(
  durationMs: number,
  downbeatsMs: number[],
  pool: PoolClip[],
  random: () => number = Math.random,
  { pacing = "smart", firstClipId }: { pacing?: Pacing; firstClipId?: string } = {},
): ClipCut[] {
  const usable = pool.filter((c) => (c.durationMs ?? 0) >= 500);
  if (!usable.length) return [];
  const edges = [0, ...cutPoints(durationMs, downbeatsMs, pacing), durationMs];
  const cuts: ClipCut[] = [];
  const recentSources: string[] = [];
  const sourceUses = new Map<string, number>();
  const clipUses = new Map<string, number>();
  const pickOne = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const fewest = <T,>(list: T[], count: (x: T) => number) => {
    const min = Math.min(...list.map(count));
    return list.filter((x) => count(x) === min);
  };
  let previous: string | null = null;
  for (let i = 0; i < edges.length - 1; i++) {
    const fromMs = edges[i];
    const toMs = edges[i + 1];
    const length = toMs - fromMs;
    const notPrevious = usable.filter((c) => c.id !== previous);
    const candidates = notPrevious.length ? notPrevious : usable;
    const longEnough = candidates.filter((c) => (c.durationMs ?? 0) >= length);
    const choices = longEnough.length ? longEnough : candidates;
    const first = i === 0 && firstClipId ? usable.find((c) => c.id === firstClipId) : undefined;
    let clip = first;
    if (!clip) {
      // Leave out the sources of the last shots, as many as still leaves something to pick.
      let fresh = choices;
      for (let back = Math.min(SOURCE_WINDOW - 1, recentSources.length); back > 0; back--) {
        const recent = new Set(recentSources.slice(-back));
        const left = choices.filter((c) => !recent.has(sourceOf(c)));
        if (left.length) {
          fresh = left;
          break;
        }
      }
      const source = pickOne(fewest([...new Set(fresh.map(sourceOf))], (s) => sourceUses.get(s) ?? 0));
      clip = pickOne(fewest(fresh.filter((c) => sourceOf(c) === source), (c) => clipUses.get(c.id) ?? 0));
    }
    const spare = Math.max((clip.durationMs ?? 0) - length, 0);
    cuts.push({ clipId: clip.id, fromMs, toMs, clipOffsetMs: Math.round(random() * spare) });
    previous = clip.id;
    recentSources.push(sourceOf(clip));
    sourceUses.set(sourceOf(clip), (sourceUses.get(sourceOf(clip)) ?? 0) + 1);
    clipUses.set(clip.id, (clipUses.get(clip.id) ?? 0) + 1);
  }
  return cuts;
}

/** A repeatable random number generator (mulberry32), so a batch's plans can be made again from its seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
