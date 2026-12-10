import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { filterVideos, groupVideos, kindOf, songsIn, summarize, type VideoRow } from "./video-groups";

let n = 0;
const row = (over: Partial<VideoRow>): VideoRow => ({
  id: `v${n++}`,
  status: "done",
  progress: 1,
  createdAt: "2026-12-09T10:00:00Z",
  startMs: 0,
  endMs: 20_000,
  styleName: "Bold",
  partName: null,
  buildId: "b1",
  mode: "single",
  batchSize: null,
  isFavourite: false,
  songId: "s1",
  songTitle: "Not Home",
  ...over,
});

describe("video lists", () => {
  test("a batch's videos become one entry where its newest video was; singles and lyric videos stay one each", () => {
    const rows = [
      row({ buildId: "b1", mode: "batch" }),
      row({ buildId: "b2", mode: "lyric" }),
      row({ buildId: "b1", mode: "batch" }),
      row({ buildId: "b3", mode: "single" }),
    ];
    const items = groupVideos(rows);
    assert.deepEqual(
      items.map((i) => (i.kind === "batch" ? `batch:${i.rows.length}` : i.row.mode)),
      ["batch:2", "lyric", "single"],
    );
    assert.deepEqual(items.map(kindOf), ["clips", "lyric", "clips"]);
  });

  test("filter by song and by kind", () => {
    const items = groupVideos([
      row({ buildId: "a", mode: "batch", songId: "s1" }),
      row({ buildId: "b", mode: "lyric", songId: "s1" }),
      row({ buildId: "c", mode: "lyric", songId: "s2" }),
    ]);
    assert.equal(filterVideos(items, {}).length, 3);
    assert.equal(filterVideos(items, { songId: "s1" }).length, 2);
    assert.equal(filterVideos(items, { kind: "lyric" }).length, 2);
    assert.equal(filterVideos(items, { songId: "s2", kind: "clips" }).length, 0);
  });

  test("search finds the song, the part or the caption style, any case", () => {
    const items = groupVideos([
      row({ buildId: "a", mode: "batch", songTitle: "Not Home", partName: "Chorus 1", styleName: "Plain" }),
      row({ buildId: "a", mode: "batch", songTitle: "Not Home", styleName: "Bold Pop" }),
      row({ buildId: "b", mode: "lyric", songTitle: "I Know", styleName: "Plain" }),
    ]);
    assert.equal(filterVideos(items, { query: "not home" }).length, 1);
    assert.equal(filterVideos(items, { query: "bold" }).length, 1, "a batch matches by any of its videos");
    assert.equal(filterVideos(items, { query: "chorus", kind: "lyric" }).length, 0);
    assert.equal(filterVideos(items, { query: "  " }).length, 2);
  });

  test("the songs to filter by: each once, by title, without deleted songs", () => {
    const songs = songsIn([
      row({ songId: "s2", songTitle: "Zebra" }),
      row({ songId: "s1", songTitle: "Apple" }),
      row({ songId: "s2", songTitle: "Zebra" }),
      row({ songId: null, songTitle: "Gone" }),
    ]);
    assert.deepEqual(songs, [
      { id: "s1", title: "Apple" },
      { id: "s2", title: "Zebra" },
    ]);
  });
});

describe("what a video entry shows", () => {
  test("a batch: counts, its parts, the starred video's picture, only starred ones posted", () => {
    const [item] = groupVideos([
      row({ buildId: "bx", mode: "batch", startMs: 61_000, endMs: 70_900, partName: "Chorus" }),
      row({ buildId: "bx", mode: "batch", startMs: 61_000, endMs: 70_900, partName: "Chorus", isFavourite: true, id: "star" }),
      row({ buildId: "bx", mode: "batch", status: "running", progress: 0.4, createdAt: "2026-12-10T08:00:00Z" }),
    ]);
    const s = summarize(item);
    assert.equal(s.kindLabel, "Batch of 3");
    assert.equal(s.status, "2 of 3 ready");
    assert.equal(s.part, "2 parts: Chorus");
    assert.equal(s.thumbId, "star");
    assert.deepEqual(s.postable.map((x) => x.id), ["star"]);
    assert.equal(s.rendering, true);
    assert.equal(s.createdAt, "2026-12-10T08:00:00Z", "the newest video's time");
    assert.equal(s.href, "/batches/bx");
  });

  test("a single video: its part and status; posted only when ready", () => {
    const s = summarize({ kind: "video", row: row({ id: "one", mode: "lyric", startMs: 0, endMs: 238_000, status: "running", progress: 0.25 }) });
    assert.equal(s.kindLabel, "Lyric video");
    assert.equal(s.part, "0:00.0 – 3:58.0");
    assert.equal(s.status, "Rendering 25%");
    assert.deepEqual(s.postable, []);
    assert.equal(s.thumbId, null);
  });
});
