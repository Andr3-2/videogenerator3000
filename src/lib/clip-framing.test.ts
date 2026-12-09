import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_FRAMING, ffmpegFilter, pieceFilter } from "./clip-framing";

test("pieceFilter reads input i and gives every label its own name", () => {
  const crop = pieceFilter(DEFAULT_FRAMING, 3);
  assert.ok(crop.startsWith("[3:v]crop=") && crop.endsWith("[v3]"));
  const blur = pieceFilter({ ...DEFAULT_FRAMING, fit: "blur" }, 2);
  for (const label of ["[2:v]", "[a2]", "[b2]", "[bg2]", "[fg2]", "[v2]"]) assert.ok(blur.includes(label), label);
  assert.ok(!/\[(0:v|a|b|bg|fg|v)\]/.test(blur));
  assert.equal(pieceFilter(DEFAULT_FRAMING, 0).replace("[0:v]", "").replace("[v0]", "[v]"), ffmpegFilter(DEFAULT_FRAMING).replace("[0:v]", ""));
});
