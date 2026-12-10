import assert from "node:assert/strict";
import { test } from "node:test";
import { findTyped, moveActive, placeMenu } from "./listbox";

const none = (n: number) => Array<boolean>(n).fill(false);

test("arrows move through the options and stop at the ends, skipping disabled ones", () => {
  const off = [false, true, false, false];
  assert.equal(moveActive("ArrowDown", -1, off), 0);
  assert.equal(moveActive("ArrowDown", 0, off), 2, "skips the disabled one");
  assert.equal(moveActive("ArrowDown", 3, off), 3, "stays on the last");
  assert.equal(moveActive("ArrowUp", 2, off), 0);
  assert.equal(moveActive("ArrowUp", 0, off), 0, "stays on the first");
  assert.equal(moveActive("ArrowUp", -1, off), 3, "nothing active: up goes to the last");
  assert.equal(moveActive("Home", 3, [true, false, false]), 1);
  assert.equal(moveActive("End", 0, [false, false, true]), 1);
  assert.equal(moveActive("a", 0, none(3)), null);
  assert.equal(moveActive("ArrowDown", -1, [true, true]), null, "all disabled");
});

test("typing finds an option by its first letters, and the same letter again moves to the next", () => {
  const labels = ["Sample lyrics", "Not Home", "Nova", "Ébano", "I Know"];
  assert.equal(findTyped("n", labels, -1, none(5)), 1);
  assert.equal(findTyped("n", labels, 1, none(5)), 2, "same letter moves on");
  assert.equal(findTyped("nn", labels, 2, none(5)), 1, "wraps round");
  assert.equal(findTyped("nov", labels, 1, none(5)), 2);
  assert.equal(findTyped("not", labels, 1, none(5)), 1, "a longer word keeps the current match");
  assert.equal(findTyped("eb", labels, 0, none(5)), 3, "accents ignored");
  assert.equal(findTyped("n", labels, -1, [false, true, false, false, false]), 2, "skips disabled");
  assert.equal(findTyped("z", labels, 0, none(5)), null);
});

test("the list opens below the trigger, or above when there's no room, inside the window", () => {
  const below = placeMenu({ top: 100, bottom: 136, left: 50, width: 200 }, 1000, 800, 300);
  assert.deepEqual(below, { top: 140, left: 50, width: 200, maxHeight: 300, above: false });

  const above = placeMenu({ top: 700, bottom: 736, left: 50, width: 200 }, 1000, 800, 300);
  assert.equal(above.above, true);
  assert.equal(above.top, 700 - 4 - 300);

  const squeezed = placeMenu({ top: 100, bottom: 136, left: 50, width: 200 }, 1000, 300, 400);
  assert.equal(squeezed.above, false, "more room below than above");
  assert.equal(squeezed.maxHeight, 300 - 136 - 4 - 8);

  const right = placeMenu({ top: 0, bottom: 36, left: 950, width: 40 }, 1000, 800, 100);
  assert.equal(right.width, 160, "at least the minimum width");
  assert.equal(right.left, 1000 - 8 - 160, "kept inside the window");
});
