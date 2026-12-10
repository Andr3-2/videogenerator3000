import assert from "node:assert/strict";
import { test } from "node:test";
import { clampView, fitView, follow, ticksIn, wheelView, zoomAround } from "./timeline-view";

const LEN = 200_000;
const MIN = 2000;
const wheel = (deltaY: number, ctrlKey = false, deltaX = 0) => ({ deltaX, deltaY, ctrlKey, metaKey: false });

test("a view stays inside the song and no narrower than the closest zoom", () => {
  assert.deepEqual(clampView(-5000, 10_000, LEN, MIN), { from: 0, to: 10_000 });
  assert.deepEqual(clampView(195_000, 10_000, LEN, MIN), { from: 190_000, to: 200_000 });
  assert.deepEqual(clampView(50_000, 500, LEN, MIN), { from: 50_000, to: 52_000 });
  assert.deepEqual(clampView(0, 999_999, LEN, MIN), { from: 0, to: LEN });
  assert.deepEqual(clampView(0, 500, 1000, MIN), { from: 0, to: 1000 }, "shorter than the closest zoom: the whole thing");
});

test("zooming keeps the point under the pointer where it is", () => {
  const v = { from: 0, to: 100_000 };
  const z = zoomAround(v, 25_000, 0.5, LEN, MIN);
  assert.equal(z.to - z.from, 50_000);
  assert.equal((25_000 - z.from) / (z.to - z.from), 0.25);
});

test("Ctrl + wheel zooms around the pointer, the wheel alone scrolls", () => {
  const v = { from: 100_000, to: 120_000 };
  const zin = wheelView(v, wheel(-200, true), 0.5, 1000, LEN, MIN);
  assert.ok(zin.to - zin.from < 20_000);
  assert.ok(Math.abs((zin.from + zin.to) / 2 - 110_000) < 1, "around the middle, where the pointer is");
  const zout = wheelView(v, wheel(200, true), 0.5, 1000, LEN, MIN);
  assert.ok(zout.to - zout.from > 20_000);
  const s = wheelView(v, wheel(100), 0.5, 1000, LEN, MIN);
  assert.deepEqual(s, { from: 102_000, to: 122_000 }, "100 px of a 1000 px timeline: a tenth of the view");
  assert.deepEqual(wheelView(v, wheel(5, false, -100), 0.5, 1000, LEN, MIN), { from: 98_000, to: 118_000 }, "sideways wins when bigger");
});

test("fit shows a stretch at about a third of the view, follow brings the playhead back into view", () => {
  assert.deepEqual(fitView({ startMs: 60_000, endMs: 70_000 }, LEN, MIN), { from: 50_000, to: 80_000 });
  assert.deepEqual(fitView({ startMs: 0, endMs: 2000 }, LEN, MIN), { from: 0, to: 20_000 });
  const v = { from: 0, to: 10_000 };
  assert.equal(follow(v, 5000, LEN, MIN), v);
  assert.deepEqual(follow(v, 50_000, LEN, MIN), { from: 48_000, to: 58_000 });
});

test("ticks: about six across the view, on round times", () => {
  const { step, ticks } = ticksIn({ from: 1000, to: 31_000 });
  assert.equal(step, 5000);
  assert.deepEqual(ticks, [5000, 10_000, 15_000, 20_000, 25_000, 30_000]);
});
