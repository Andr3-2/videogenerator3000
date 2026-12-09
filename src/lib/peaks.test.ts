import assert from "node:assert/strict";
import { test } from "node:test";
import { peaksFromPcm } from "./peaks";

test("the loudest sample of each slice, scaled to 0-255 by the loudest of all", () => {
  // 10 samples a slice at 1000 samples a second and 100 slices a second.
  const pcm = new Int16Array([...Array(10).fill(100), ...Array(10).fill(-400), 0, 0, 200]);
  assert.deepEqual(peaksFromPcm(pcm, 1000, 100), [64, 255, 128]);
});

test("silence stays at zero", () => {
  assert.deepEqual(peaksFromPcm(new Int16Array(25), 1000, 100), [0, 0, 0]);
  assert.deepEqual(peaksFromPcm(new Int16Array(0), 1000, 100), []);
});
