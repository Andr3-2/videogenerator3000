import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PUT } from "@/app/api/songs/[id]/sections/route";

// Saving sections: requests that can't be right are refused before the song is looked up (that needs Postgres).
const id = "00000000-0000-4000-8000-000000000000";
const put = (songId: string, body: unknown) =>
  PUT(new Request(`http://app/api/songs/${songId}/sections`, { method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body) }), {
    params: Promise.resolve({ id: songId }),
  });

describe("PUT /api/songs/[id]/sections", () => {
  test("not a song id: 404", async () => {
    assert.equal((await put("nope", { sections: [] })).status, 404);
  });
  test("not JSON, no sections, an empty name or a fractional time: 400", async () => {
    assert.equal((await put(id, "nope")).status, 400);
    assert.equal((await put(id, { sections: [] })).status, 400);
    assert.equal((await put(id, { sections: [{ label: " ", startMs: 0, endMs: 1000 }] })).status, 400);
    assert.equal((await put(id, { sections: [{ label: "Verse", startMs: 0, endMs: 10.5 }] })).status, 400);
  });
});
