import assert from "node:assert/strict";
import { test } from "node:test";
import { keepIfSame } from "./same-json";

test("keepIfSame: the old object when the data is the same, the new one when it changed", () => {
  const prev = [{ id: "a", status: "running", progress: 0.5 }];
  assert.equal(keepIfSame(prev, [{ id: "a", status: "running", progress: 0.5 }]), prev);
  const changed = [{ id: "a", status: "running", progress: 0.6 }];
  assert.equal(keepIfSame(prev, changed), changed);
  assert.equal(keepIfSame<typeof prev | null>(null, prev), prev);
  assert.equal(keepIfSame<typeof prev | null>(prev, null), null);
});
