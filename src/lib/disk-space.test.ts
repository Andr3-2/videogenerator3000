import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DISK_FULL_MESSAGE, failureMessage, looksLikeDiskFull } from "./disk-space";

describe("looksLikeDiskFull", () => {
  test("spots the ways tools say the disk is full", () => {
    assert.equal(looksLikeDiskFull(Object.assign(new Error("write failed"), { code: "ENOSPC" })), true);
    assert.equal(looksLikeDiskFull(new Error("ENOSPC: no space left on device, write")), true);
    assert.equal(looksLikeDiskFull(new Error("av_interleaved_write_frame(): No space left on device")), true);
    assert.equal(looksLikeDiskFull(new Error("yt-dlp: unable to write data: [Errno 28] No space left on device")), true);
  });

  test("leaves other failures alone", () => {
    assert.equal(looksLikeDiskFull(new Error("YouTube says this video is unavailable or private.")), false);
    assert.equal(looksLikeDiskFull("ffmpeg exited with code 1"), false);
  });
});

describe("failureMessage", () => {
  test("uses the disk-full message when the error says so", async () => {
    assert.equal(await failureMessage(new Error("No space left on device"), "."), DISK_FULL_MESSAGE);
  });

  test("keeps the first line of other errors when there is space", async () => {
    assert.equal(await failureMessage(new Error("Something broke\nstack"), "."), "Something broke");
  });
});
