import assert from "node:assert/strict";
import { test } from "node:test";
import { parseVolume } from "./volume";

test("a stored volume reads back between 0 and 1", () => {
  assert.equal(parseVolume("0.4"), 0.4);
  assert.equal(parseVolume("0"), 0);
  assert.equal(parseVolume("3"), 1);
  assert.equal(parseVolume("-1"), 0);
});

test("nothing stored, or something that isn't a number, gives no volume", () => {
  assert.equal(parseVolume(null), null);
  assert.equal(parseVolume(""), null);
  assert.equal(parseVolume("loud"), null);
});
