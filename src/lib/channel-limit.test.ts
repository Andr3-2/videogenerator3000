import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isDailyLimitError, LIMIT_MARGIN_MS, LIMIT_WINDOW_MS, nextFreeTime } from "@/lib/channel-limit";

const h = (n: number) => new Date(Date.UTC(2026, 11, 13) + n * 3600_000);

describe("channel daily limit", () => {
  test("room when fewer than the limit went out in the last 24 hours", () => {
    assert.equal(nextFreeTime([h(-30), h(-20)], h(0), 2), null);
    assert.equal(nextFreeTime([], h(0), 2), null);
  });

  test("full: waits until the oldest that must drop out is 24 hours old, plus a margin", () => {
    // 22:00 yesterday and 16:40 today; the 18:00 post waits until 22:10.
    const at = nextFreeTime([h(-2), h(-20)], h(0), 2);
    assert.equal(at?.getTime(), h(-20).getTime() + LIMIT_WINDOW_MS + LIMIT_MARGIN_MS);
  });

  test("more than the limit in the window (a post sent by hand in Buffer) waits for enough to drop", () => {
    const at = nextFreeTime([h(-1), h(-5), h(-10)], h(0), 2);
    assert.equal(at?.getTime(), h(-5).getTime() + LIMIT_WINDOW_MS + LIMIT_MARGIN_MS);
  });

  test("an unknown limit is taken from what went out when Buffer refuses", () => {
    const at = nextFreeTime([h(-3), h(-8)], h(0));
    assert.equal(at?.getTime(), h(-8).getTime() + LIMIT_WINDOW_MS + LIMIT_MARGIN_MS);
    // Refused with nothing in the window: try again shortly.
    assert.equal(nextFreeTime([], h(0))?.getTime(), h(0).getTime() + LIMIT_MARGIN_MS);
  });

  test("recognises Buffer's refusal", () => {
    assert.ok(isDailyLimitError("The daily posting limit for this channel has been reached! Please try reducing the amount of times per day in your schedule and try again later."));
    assert.ok(!isDailyLimitError("Video could not be read"));
    assert.ok(!isDailyLimitError(null));
  });
});
