import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { POST } from "@/app/api/posts/bulk/route";
import { MIN_LEAD_MS, parseBulkChange } from "@/lib/bulk-posts";

const now = new Date("2026-12-10T19:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const inMs = (ms: number) => new Date(now.getTime() + ms).toISOString();
const move = (...times: string[]) => ({ action: "move", items: times.map((scheduledAt, i) => ({ id: id(i + 1), scheduledAt })) });

describe("parseBulkChange", () => {
  test("accepts new times at least a minute away, and removing", () => {
    assert.equal(parseBulkChange(move(inMs(MIN_LEAD_MS), inMs(86_400_000)), now).ok, true);
    assert.equal(parseBulkChange({ action: "remove", ids: [id(1)] }, now).ok, true);
  });

  test("refuses a time in the past or under a minute away, saying how many", () => {
    const one = parseBulkChange(move(inMs(-1000)), now);
    assert.deepEqual(one, { ok: false, error: "The new time is in the past or less than a minute away. Pick times at least a minute from now." });
    const some = parseBulkChange(move(inMs(MIN_LEAD_MS - 1), inMs(3600_000), inMs(-86_400_000)), now);
    assert.match(some.ok ? "" : some.error, /^2 of the new times are in the past or less than a minute away/);
    const all = parseBulkChange(move(inMs(0), inMs(30_000)), now);
    assert.match(all.ok ? "" : all.error, /^All the new times are/);
  });

  test("refuses what isn't a valid change", () => {
    for (const body of [
      null,
      {},
      { action: "move", items: [] },
      { action: "move", items: [{ id: "nope", scheduledAt: inMs(MIN_LEAD_MS) }] },
      move("tomorrow"),
      { action: "remove", ids: [] },
    ]) {
      assert.deepEqual(parseBulkChange(body, now), { ok: false, error: "That change isn't valid." }, JSON.stringify(body));
    }
  });
});

describe("POST /api/posts/bulk refuses before touching the database", () => {
  const post = (body: unknown) =>
    POST(new Request("http://x/api/posts/bulk", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

  test("a time in the past: 400 with the message", async () => {
    const res = await post(move(new Date(Date.now() - 60_000).toISOString()));
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /in the past or less than a minute away/);
  });

  test("not JSON, or not a valid change: 400", async () => {
    for (const body of ["{", { action: "shuffle" }]) assert.equal((await post(body)).status, 400);
  });
});

describe("parseBulkChange: one caption for many posts", () => {
  test("accepts a caption, a title, or both", () => {
    assert.equal(parseBulkChange({ action: "text", ids: [id(1), id(2)], text: "New caption" }, now).ok, true);
    assert.equal(parseBulkChange({ action: "text", ids: [id(1)], text: "" }, now).ok, true);
    assert.equal(parseBulkChange({ action: "text", ids: [id(1)], title: "A title" }, now).ok, true);
    assert.equal(parseBulkChange({ action: "text", ids: [id(1)], text: "x", title: "A title" }, now).ok, true);
  });

  test("refuses nothing to change, a blank title or too much text", () => {
    for (const body of [
      { action: "text", ids: [id(1)] },
      { action: "text", ids: [], text: "x" },
      { action: "text", ids: [id(1)], title: "   " },
      { action: "text", ids: [id(1)], title: "t".repeat(101) },
      { action: "text", ids: [id(1)], text: "x".repeat(5001) },
    ]) {
      assert.equal(parseBulkChange(body, now).ok, false, JSON.stringify(body));
    }
  });
});
