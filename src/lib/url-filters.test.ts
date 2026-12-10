import assert from "node:assert/strict";
import { test } from "node:test";
import { anyFilter, joinList, listParam, queryWith, readFilters } from "./url-filters";

test("filters read from the address, missing or empty ones as null", () => {
  assert.deepEqual(readFilters("?q=rain&kind=&song=s1", ["q", "kind", "mood"]), { q: "rain", kind: null, mood: null });
  assert.deepEqual(readFilters("", ["q"]), { q: null });
});

test("changing filters keeps the other parameters and drops cleared ones", () => {
  assert.equal(queryWith("?tab=stock&q=dark", { search: "sky" }), "?tab=stock&q=dark&search=sky");
  assert.equal(queryWith("?tab=stock&q=dark", { q: null }), "?tab=stock");
  assert.equal(queryWith("?q=dark", { q: "" }), "");
  assert.equal(queryWith("?q=dark", { q: undefined }), "?q=dark", "undefined leaves it as it is");
  assert.equal(queryWith("", { q: "a b&c" }), "?q=a+b%26c");
});

test("tags travel as one comma-separated parameter", () => {
  assert.deepEqual(listParam("a,b"), ["a", "b"]);
  assert.deepEqual(listParam(null), []);
  assert.equal(joinList(["a", "b"]), "a,b");
  assert.equal(joinList([]), null);
});

test("Clear filters shows only when one is on", () => {
  assert.equal(anyFilter({ q: null, kind: null }), false);
  assert.equal(anyFilter({ q: null, kind: "lyric" }), true);
});
