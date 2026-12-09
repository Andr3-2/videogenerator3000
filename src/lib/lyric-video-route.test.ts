import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { POST } from "@/app/api/builds/lyric/route";

// Starting a lyric video: a request that isn't complete is refused before anything is looked up. (Finding the song,
// the video and the style needs Postgres.)
const post = (body: unknown) =>
  POST(new Request("http://app/api/builds/lyric", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

const id = "00000000-0000-4000-8000-000000000000";
const full = { sourceId: id, songId: id, captionStyleId: id, songStartMs: 0, songEndMs: 60_000, pieces: [{ atMs: 0, footageMs: 0, lengthMs: 60_000 }] };

describe("POST /api/builds/lyric", () => {
  test("not JSON: 400", async () => {
    const res = await POST(new Request("http://app/api/builds/lyric", { method: "POST", body: "nope" }));
    assert.equal(res.status, 400);
  });

  for (const missing of Object.keys(full)) {
    test(`without ${missing}: 400, asking for every choice`, async () => {
      const res = await post(Object.fromEntries(Object.entries(full).filter(([k]) => k !== missing)));
      assert.equal(res.status, 400);
      assert.match((await res.json()).error, /Choose a video, a song, where the footage goes and a caption style/);
    });
  }

  test("a negative or fractional time, no pieces, or a piece under half a second: 400", async () => {
    assert.equal((await post({ ...full, songStartMs: -1 })).status, 400);
    assert.equal((await post({ ...full, songEndMs: 1.5 })).status, 400);
    assert.equal((await post({ ...full, pieces: [] })).status, 400);
    assert.equal((await post({ ...full, pieces: [{ atMs: 0, footageMs: 0, lengthMs: 100 }] })).status, 400);
  });
});
