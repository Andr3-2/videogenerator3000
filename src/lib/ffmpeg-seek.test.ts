import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { toolError, withSeek } from "@/lib/ffmpeg-seek";

describe("withSeek", () => {
  const args = ["-y", "-v", "error", "-i", "in.webm", "-frames:v", "1", "out.jpg"];

  test("jump: -ss before the input", () => {
    assert.deepEqual(withSeek(args, "in.webm", 1.5, "jump"), ["-y", "-v", "error", "-ss", "1.5", "-i", "in.webm", "-frames:v", "1", "out.jpg"]);
  });

  test("decode: -ss right after the input", () => {
    assert.deepEqual(withSeek(args, "in.webm", 15, "decode"), ["-y", "-v", "error", "-i", "in.webm", "-ss", "15", "-frames:v", "1", "out.jpg"]);
  });

  test("no seek at 0; an input that isn't there is a mistake", () => {
    assert.deepEqual(withSeek(args, "in.webm", 0, "jump"), args);
    assert.throws(() => withSeek(args, "other.mp4", 1, "jump"));
  });
});

describe("toolError", () => {
  test("skips ffmpeg's 'Last message repeated' line and says the video couldn't be read", () => {
    const stderr = "Error while decoding stream #0:0: Invalid data found when processing input\n    Last message repeated 599 times\n";
    assert.equal(toolError(stderr, "ffmpeg"), "ffmpeg couldn't read this video (Error while decoding stream #0:0: Invalid data found when processing input).");
  });

  test("otherwise the last line; nothing at all is 'failed'", () => {
    assert.equal(toolError("a\nNo such file or directory\n", "ffmpeg"), "No such file or directory");
    assert.equal(toolError("  \n", "yt-dlp"), "yt-dlp failed");
  });
});
