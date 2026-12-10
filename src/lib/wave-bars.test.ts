import assert from "node:assert/strict";
import { test } from "node:test";
import { barsOf } from "./wave-bars";

test("each bar is the loudest peak in its stretch, 0 to 1", () => {
  assert.deepEqual(barsOf([0, 255, 51, 102], 2), [1, 0.4]);
  assert.deepEqual(barsOf([255], 3), [1, 1, 1], "fewer peaks than bars repeats them");
  assert.deepEqual(barsOf([], 4), []);
  assert.equal(barsOf(Array(1000).fill(128)).length, 64);
});
