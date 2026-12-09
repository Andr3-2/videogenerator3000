import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { planBatch } from "./batch";
import { planCuts, seeded, SOURCE_WINDOW, type PoolClip } from "./cut-plan";

// A source with 30 clips, one with 3, and two with 4.
const clipsOf = (source: string, n: number): PoolClip[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${source}-${i}`, durationMs: 10_000, sourceId: source }));
const pool = [...clipsOf("big", 30), ...clipsOf("small", 3), ...clipsOf("a", 4), ...clipsOf("b", 4)];
const sourceOfCut = (id: string) => id.split("-")[0];

describe("planCuts sources", () => {
  test("a source comes back at most once in any 4 shots in a row", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const cuts = planCuts(60_000, [], pool, seeded(seed), { pacing: "energy" });
      const sources = cuts.map((c) => sourceOfCut(c.clipId));
      for (let i = 0; i + SOURCE_WINDOW <= sources.length; i++) {
        const window = sources.slice(i, i + SOURCE_WINDOW);
        assert.equal(new Set(window).size, SOURCE_WINDOW, `seed ${seed}: ${window.join(",")}`);
      }
    }
  });

  test("sources are shared out evenly, not by how many clips they have", () => {
    const cuts = planCuts(60_000, [], pool, seeded(7), { pacing: "energy" });
    const counts = new Map<string, number>();
    for (const c of cuts) counts.set(sourceOfCut(c.clipId), (counts.get(sourceOfCut(c.clipId)) ?? 0) + 1);
    const values = [...counts.values()];
    assert.equal(counts.size, 4);
    assert.ok(Math.max(...values) - Math.min(...values) <= 1, JSON.stringify([...counts]));
  });

  test("with fewer sources, they take turns instead of repeating", () => {
    const two = [...clipsOf("a", 5), ...clipsOf("b", 5)];
    const sources = planCuts(30_000, [], two, seeded(3), { pacing: "energy" }).map((c) => sourceOfCut(c.clipId));
    for (let i = 1; i < sources.length; i++) assert.notEqual(sources[i], sources[i - 1]);
  });

  test("a single source still fills the video, without the same clip twice in a row", () => {
    const cuts = planCuts(30_000, [], clipsOf("only", 3), seeded(5), { pacing: "energy" });
    assert.ok(cuts.length > 3);
    for (let i = 1; i < cuts.length; i++) assert.notEqual(cuts[i].clipId, cuts[i - 1].clipId);
  });

  test("clips without a source count as their own", () => {
    const loose: PoolClip[] = [{ id: "x", durationMs: 5000 }, { id: "y", durationMs: 5000 }, ...clipsOf("big", 10)];
    const sources = planCuts(20_000, [], loose, seeded(9), { pacing: "energy" }).map((c) => c.clipId.split("-")[0]);
    assert.ok(sources.includes("x") && sources.includes("y"));
  });
});

describe("planBatch openers", () => {
  test("the first videos open on different sources", () => {
    const videos = planBatch({ size: 4, styleIds: ["s"], parts: [{ durationMs: 15_000, downbeatsMs: [] }], pool, pacing: "smart", seed: 11 });
    assert.equal(new Set(videos.map((v) => sourceOfCut(v.cuts[0].clipId))).size, 4);
  });
});
