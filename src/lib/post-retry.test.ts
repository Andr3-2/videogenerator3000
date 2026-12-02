import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isMissed, MISSED_AFTER_MS, nextTry } from "@/lib/post-retry";

const due = new Date("2026-12-10T19:00:00Z");
const min = 60_000;
const after = (from: Date, ms: number) => new Date(from.getTime() + ms);

describe("nextTry", () => {
  test("backs off 1, 5, 15, then every 30 minutes", () => {
    const now = after(due, 10 * min);
    const waits = [1, 2, 3, 4, 5, 9].map((tries) => (nextTry(tries, now, due).getTime() - now.getTime()) / min);
    assert.deepEqual(waits, [1, 5, 15, 30, 30, 30]);
  });

  test("never later than the missed limit", () => {
    const now = after(due, MISSED_AFTER_MS - 10 * min);
    assert.equal(nextTry(4, now, due).getTime(), due.getTime() + MISSED_AFTER_MS);
  });

  test("12 hours of failing is about 27 tries, not one every 30-second round (~1,400)", () => {
    let now = due;
    let tries = 0;
    while (!isMissed(due, now)) {
      tries++;
      const next = nextTry(tries, now, due);
      // At the limit the next round is the one that marks it missed.
      now = next.getTime() === due.getTime() + MISSED_AFTER_MS ? after(next, 30_000) : next;
    }
    assert.ok(tries >= 25 && tries <= 28, `${tries} tries`);
  });
});

test("isMissed: only past 12 hours after its time", () => {
  assert.equal(isMissed(due, after(due, MISSED_AFTER_MS)), false);
  assert.equal(isMissed(due, after(due, MISSED_AFTER_MS + 1)), true);
});
