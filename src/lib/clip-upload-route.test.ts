import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { POST } from "@/app/api/clips/route";

// Uploading a video to the Library: refused before a byte is saved when the name is wrong or the file is empty.
// (Saving it needs Postgres; the streaming itself is covered in save-stream.test.ts.)
const post = (query: string, headers: Record<string, string> = {}) =>
  POST(new Request(`http://app/api/clips${query}`, { method: "POST", headers, body: new Uint8Array(4) }));

describe("POST /api/clips", () => {
  test("an empty file: 400", async () => {
    const res = await post("?name=gig.mp4", { "Content-Length": "0" });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /empty/);
  });

  test("without a file name: 400", async () => {
    assert.equal((await post("")).status, 400);
  });

  test("not a video file: 400, naming it", async () => {
    const res = await post("?name=notes.txt");
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /"notes.txt" isn't a video file/);
  });
});
