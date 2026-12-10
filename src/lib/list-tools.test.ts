import assert from "node:assert/strict";
import { test } from "node:test";
import { allState, clickSelect, noSelection, pickedIn, setMany } from "./selection";
import { nextSort, parseSort, sortParam, sortRows } from "./sort-rows";

const ids = ["a", "b", "c", "d", "e"];

test("a click ticks one; Shift-click ticks the stretch from the last click", () => {
  let s = clickSelect(noSelection, ids, "b", true, false);
  assert.deepEqual(pickedIn(s, ids), ["b"]);
  s = clickSelect(s, ids, "d", true, true);
  assert.deepEqual(pickedIn(s, ids), ["b", "c", "d"]);
  s = clickSelect(s, ids, "c", false, false);
  assert.deepEqual(pickedIn(s, ids), ["b", "d"]);
  s = clickSelect(s, ids, "a", false, true);
  assert.deepEqual(pickedIn(s, ids), ["d"], "Shift-click unticks the stretch c..a");
  s = clickSelect(s, ids, "e", true, false, (x) => x !== "e");
  assert.deepEqual(pickedIn(s, ids), ["d"], "items that can't be picked are left out");
});

test("Shift-click with the last click hidden by a filter picks just the one", () => {
  const s = clickSelect({ picked: new Set(["z"]), anchor: "z" }, ids, "c", true, true);
  assert.deepEqual(pickedIn(s, ids), ["c"]);
  assert.equal(s.picked.has("z"), true, "hidden picks are kept");
});

test("select all and its box", () => {
  let s = setMany(noSelection, ids, true);
  assert.equal(allState(s, ids), "all");
  s = clickSelect(s, ids, "a", false, false);
  assert.equal(allState(s, ids), "some");
  s = setMany(s, ids, false);
  assert.equal(allState(s, ids), "none");
});

test("sorting puts empty values last both ways and keeps ties in order", () => {
  const rows = [
    { n: "b", v: 2 },
    { n: "x", v: null },
    { n: "a", v: 10 },
    { n: "c", v: 2 },
  ];
  assert.deepEqual(
    sortRows(rows, (r) => r.v, "desc").map((r) => r.n),
    ["a", "b", "c", "x"],
  );
  assert.deepEqual(
    sortRows(rows, (r) => r.v, "asc").map((r) => r.n),
    ["b", "c", "a", "x"],
  );
  assert.deepEqual(
    sortRows([{ t: "Song 10" }, { t: "song 2" }, { t: "Ébano" }], (r) => r.t, "asc").map((r) => r.t),
    ["Ébano", "song 2", "Song 10"],
    "words: case and accents ignored, numbers in order",
  );
});

test("a column click turns the order round or starts the new column its natural way; kept in the address", () => {
  const natural = (k: string) => (k === "title" ? "asc" : "desc");
  assert.deepEqual(nextSort({ key: "likes", dir: "desc" }, "likes", "desc"), { key: "likes", dir: "asc" });
  assert.deepEqual(nextSort({ key: "likes", dir: "asc" }, "title", "asc"), { key: "title", dir: "asc" });
  assert.equal(sortParam({ key: "likes", dir: "desc" }, natural), "likes");
  assert.equal(sortParam({ key: "likes", dir: "asc" }, natural), "-likes");
  assert.deepEqual(parseSort("-likes", natural, { key: "x", dir: "asc" }), { key: "likes", dir: "asc" });
  assert.deepEqual(parseSort("title", natural, { key: "x", dir: "asc" }), { key: "title", dir: "asc" });
  assert.deepEqual(parseSort(null, natural, { key: "x", dir: "asc" }), { key: "x", dir: "asc" });
});
