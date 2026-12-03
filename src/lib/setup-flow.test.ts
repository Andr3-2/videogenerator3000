import assert from "node:assert/strict";
import { test } from "node:test";
import { backward, clampStep, FLOW_START, forward, suggestedArtistName } from "@/lib/setup-flow";

const ids = ["use", "clips", "song", "finish"];

test("Get started leaves the intro page without checking anything", () => {
  assert.deepEqual(forward(FLOW_START, ids), { at: 0, passed: [] });
});

test("Next checks the step it was pressed on", () => {
  let f = forward(FLOW_START, ids);
  f = forward(f, ids);
  f = forward(f, ids);
  assert.deepEqual(f, { at: 2, passed: ["use", "clips"] });
});

test("Back keeps the checks, and Next again doesn't repeat them", () => {
  let f = forward(forward(forward(FLOW_START, ids), ids), ids);
  f = backward(f, ids);
  assert.deepEqual(f, { at: 1, passed: ["use", "clips"] });
  assert.deepEqual(forward(f, ids), { at: 2, passed: ["use", "clips"] });
});

test("Back from the first step is the intro page; never further", () => {
  assert.equal(backward({ at: 0, passed: [] }, ids).at, -1);
  assert.equal(backward(FLOW_START, ids).at, -1);
});

test("never past the last step; fewer steps bring the current one back in range", () => {
  assert.equal(forward({ at: 3, passed: [] }, ids).at, 3);
  assert.equal(clampStep(7, ids), 3);
  assert.equal(forward({ at: 7, passed: [] }, ids).passed[0], "finish");
});

test("the artist name starts empty while it's the made-up one, else it's kept", () => {
  assert.equal(suggestedArtistName("My band"), "");
  assert.equal(suggestedArtistName("The Midnight Owls"), "The Midnight Owls");
});
