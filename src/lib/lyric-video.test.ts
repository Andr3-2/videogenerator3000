import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LYRIC_MAX_MS, LyricVideoInput, lyricLength } from "@/lib/lyric-video";

const min = 60_000;

describe("lyricLength", () => {
  test("the song runs out first: the whole rest of the song", () => {
    assert.deepEqual(lyricLength({ songMs: 3 * min, songStartMs: 10_000, footageMs: 10 * min, footageStartMs: 30_000 }), {
      ok: true,
      songStartMs: 10_000,
      songEndMs: 3 * min,
      durationMs: 3 * min - 10_000,
      endsWith: "song",
    });
  });

  test("the footage runs out first: the song is cut where the footage ends", () => {
    const out = lyricLength({ songMs: 4 * min, songStartMs: 0, footageMs: 90_000, footageStartMs: 15_000 });
    assert.deepEqual(out, { ok: true, songStartMs: 0, songEndMs: 75_000, durationMs: 75_000, endsWith: "footage" });
  });

  test("starts past the end, or under 3 seconds left, are refused", () => {
    assert.equal(lyricLength({ songMs: min, songStartMs: min, footageMs: min, footageStartMs: 0 }).ok, false);
    assert.equal(lyricLength({ songMs: min, songStartMs: 0, footageMs: min, footageStartMs: min + 1 }).ok, false);
    const short = lyricLength({ songMs: min, songStartMs: 0, footageMs: 10_000, footageStartMs: 8_000 });
    assert.ok(!short.ok && /less than 3 seconds/.test(short.error));
  });

  test("never longer than the cap", () => {
    const out = lyricLength({ songMs: 60 * min, songStartMs: 0, footageMs: 60 * min, footageStartMs: 0 });
    assert.ok(out.ok && out.durationMs === LYRIC_MAX_MS);
  });
});

test("the request needs the footage, the song, both start points and a style", () => {
  const ok = {
    sourceId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    songId: "6f9619ff-8b86-4d01-b42d-00cf4fc964fe",
    footageStartMs: 0,
    songStartMs: 12_500,
    captionStyleId: "6f9619ff-8b86-4d01-b42d-00cf4fc964fd",
  };
  assert.equal(LyricVideoInput.safeParse(ok).success, true);
  assert.equal(LyricVideoInput.safeParse({ ...ok, songStartMs: -1 }).success, false);
  assert.equal(LyricVideoInput.safeParse({ ...ok, captionStyleId: undefined }).success, false);
});
