import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isDownloadLeftover } from "./clip-files";
import { canPause, canResume, canStop, statusAfterStop, stopReason } from "./download-control";

describe("isDownloadLeftover", () => {
  const id = "4ea4daa4-35eb-478f-8363-c28d7f23177f";
  test("half-finished downloads", () => {
    assert.equal(isDownloadLeftover(id, `${id}.full.mp4.part`), true);
    assert.equal(isDownloadLeftover(id, `${id}.full.mp4`), true);
    assert.equal(isDownloadLeftover(id, `${id}.mp4.part`), true);
  });
  test("not the finished original, nor other clips' files", () => {
    assert.equal(isDownloadLeftover(id, `${id}.mp4`), false);
    assert.equal(isDownloadLeftover(id, "faa40964-aa98-444a-9265-b83757ab4781.mp4.part"), false);
  });
});

describe("download buttons", () => {
  test("pause while waiting or downloading", () => {
    assert.equal(canPause("queued"), true);
    assert.equal(canPause("running"), true);
    assert.equal(canPause("paused"), false);
    assert.equal(canPause("done"), false);
  });

  test("stop anything not finished", () => {
    for (const s of ["queued", "running", "paused"] as const) assert.equal(canStop(s), true);
    assert.equal(canStop("done"), false);
    assert.equal(canStop("failed"), false);
  });

  test("resume a paused one, or try a failed one again", () => {
    assert.equal(canResume("paused"), true);
    assert.equal(canResume("failed"), true);
    assert.equal(canResume("running"), false);
  });
});

describe("stopReason", () => {
  test("keeps going while queued or running", () => {
    assert.equal(stopReason({ status: "running" }), null);
    assert.equal(stopReason({ status: "queued" }), null);
  });

  test("stops when deleted, paused or stopped", () => {
    assert.equal(stopReason(undefined), "deleted");
    assert.equal(stopReason({ status: "paused" }), "paused");
    assert.equal(stopReason({ status: "failed" }), "stopped");
  });
});

describe("statusAfterStop", () => {
  test("a stopped transcription goes back to before it", () => {
    assert.equal(statusAfterStop("transcribing", { hasLyrics: false, hasWords: false }), "uploaded");
    assert.equal(statusAfterStop("transcribing", { hasLyrics: true, hasWords: false }), "awaiting_review");
  });

  test("a stopped analysis keeps the timings it had", () => {
    assert.equal(statusAfterStop("analysing", { hasLyrics: true, hasWords: true }), "ready");
    assert.equal(statusAfterStop("analysing", { hasLyrics: true, hasWords: false }), "awaiting_review");
  });
});
