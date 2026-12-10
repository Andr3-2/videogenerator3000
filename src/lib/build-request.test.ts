import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBuildRequest } from "./build-request";

const id = "3f1c2b4e-8a6d-4c1e-9b2f-1a2b3c4d5e6f";
const single = { mode: "single", songId: id, partId: null, startMs: 1000, endMs: 20000, singleMode: "auto", captionStyleId: id };

test("build request: many overlay warnings are cut to 50, not refused", () => {
  const r = parseBuildRequest({ ...single, overlayWarnings: Array.from({ length: 120 }, (_, i) => `w${i}`) });
  assert.ok(r.ok);
  assert.equal(r.value.mode === "single" && r.value.overlayWarnings.length, 50);
  const b = parseBuildRequest({ ...single, mode: "batch", batchSize: 10, captionStyleIds: [id], overlayWarnings: { [`0:${id}`]: Array(80).fill("x") } });
  assert.ok(b.ok);
  assert.equal(b.value.mode === "batch" && b.value.overlayWarnings[`0:${id}`].length, 50);
});

test("build request: fractional times are rounded", () => {
  const r = parseBuildRequest({ ...single, startMs: 1000.4, endMs: 20000.6, cuts: [{ clipId: id, fromMs: 0, toMs: 1999.5, clipOffsetMs: 3.2 }] });
  assert.ok(r.ok);
  assert.equal(r.value.startMs, 1000);
  assert.equal(r.value.endMs, 20001);
  assert.deepEqual(r.value.mode === "single" && r.value.cuts?.[0], { clipId: id, fromMs: 0, toMs: 2000, clipOffsetMs: 3 });
});

test("build request: no mode means single; a bad field is named", () => {
  const old: Record<string, unknown> = { ...single };
  delete old.mode;
  assert.ok(parseBuildRequest(old).ok);
  const bad = parseBuildRequest({ ...single, captionStyleId: "nope" });
  assert.ok(!bad.ok);
  assert.match(bad.error, /captionStyleId/);
});
