import assert from "node:assert/strict";
import { test } from "node:test";
import { orphans } from "./orphans";

test("orphans: waiting ids without a job, in their order", () => {
  assert.deepEqual(orphans(["a", "b", "c"], ["b", undefined]), ["a", "c"]);
  assert.deepEqual(orphans(["a"], ["a", "x"]), []);
  assert.deepEqual(orphans([], ["a"]), []);
});
