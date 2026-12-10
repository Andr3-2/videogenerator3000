import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyHistory, record, redoStep, undoKey, undoStep } from "./undo-history";

test("undo steps back through the changes, redo forward again", () => {
  let h = emptyHistory<number>();
  h = record(h, 1); // 1 -> 2
  h = record(h, 2); // 2 -> 3
  const u1 = undoStep(h, 3)!;
  assert.equal(u1.value, 2);
  const u2 = undoStep(u1.history, 2)!;
  assert.equal(u2.value, 1);
  assert.equal(undoStep(u2.history, 1), null, "nothing left to undo");
  const r1 = redoStep(u2.history, 1)!;
  assert.equal(r1.value, 2);
  assert.equal(redoStep(r1.history, 2)!.value, 3);
});

test("a new change after undoing drops what could be redone, and old steps fall off", () => {
  let h = record(record(emptyHistory<string>(), "a"), "b");
  const u = undoStep(h, "c")!;
  h = record(u.history, "b");
  assert.equal(redoStep(h, "x"), null);
  let long = emptyHistory<number>();
  for (let i = 0; i < 10; i++) long = record(long, i, 3);
  assert.deepEqual(long.past, [7, 8, 9]);
});

test("the shortcuts: Ctrl/⌘+Z undoes, with Shift or Ctrl+Y redoes", () => {
  const k = (key: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) =>
    undoKey({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
  assert.equal(k("z", { ctrlKey: true }), "undo");
  assert.equal(k("Z", { metaKey: true, shiftKey: true }), "redo");
  assert.equal(k("y", { ctrlKey: true }), "redo");
  assert.equal(k("z"), null);
  assert.equal(k("z", { ctrlKey: true, altKey: true }), null);
});
