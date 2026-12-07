import assert from "node:assert/strict";
import { test } from "node:test";
import { renderBlocker } from "./render-ready";

test("renderBlocker: a mood and a style are needed, and the part's length must be fine", () => {
  const ok = { moodCount: 1, styleCount: 1, lengthError: null, batch: false };
  assert.equal(renderBlocker(ok), null);
  assert.equal(renderBlocker({ ...ok, moodCount: 0 }), "Pick at least one footage mood.");
  assert.equal(renderBlocker({ ...ok, styleCount: 0 }), "Pick a caption style.");
  assert.equal(renderBlocker({ ...ok, styleCount: 0, batch: true }), "Pick at least one caption style.");
  assert.equal(renderBlocker({ ...ok, moodCount: 0, lengthError: "Too short." }), "Too short.");
});
