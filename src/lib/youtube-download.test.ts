import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { downloadPercent, keepsWhole, savedPath } from "./youtube-download";

describe("downloadPercent", () => {
  test("reads yt-dlp's progress lines", () => {
    assert.equal(downloadPercent("[download]  36.4% of  163.54MiB at   13.58MiB/s ETA 00:07"), 0.364);
    assert.equal(downloadPercent("[download] 100% of  163.54MiB in 00:00:13 at 12.50MiB/s"), 1);
  });

  test("ignores other lines", () => {
    assert.equal(downloadPercent("[download] Destination: /data/clips/originals/x.full.mp4"), null);
    assert.equal(downloadPercent("/data/clips/originals/x.full.mp4"), null);
  });
});

describe("savedPath", () => {
  test("is the printed path after the progress lines", () => {
    const out = "[download]   0.0% of 163.54MiB\n[download]  50.0% of 163.54MiB\n/data/clips/originals/x.full.mp4\n";
    assert.equal(savedPath(out), "/data/clips/originals/x.full.mp4");
  });

  test("is null when nothing was downloaded", () => {
    assert.equal(savedPath(""), null);
    assert.equal(savedPath("[download] 100% of 1MiB\n"), null);
  });
});

describe("keepsWhole", () => {
  test("the whole video, give or take YouTube's rounding", () => {
    assert.equal(keepsWhole(0, 318_000, 318_420), true);
    assert.equal(keepsWhole(0, 319_000, 318_420), true);
  });

  test("a part of it", () => {
    assert.equal(keepsWhole(12_000, 27_000, 318_420), false);
    assert.equal(keepsWhole(0, 60_000, 318_420), false);
  });
});
