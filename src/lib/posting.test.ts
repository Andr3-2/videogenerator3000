// Run with: npm test (TZ is pinned to Europe/Lisbon in the script, so clock changes are tested where the app runs).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { changeTimes, localDate, scheduleTimes } from "@/lib/posting";

const at = (s: string) => new Date(s); // local time, e.g. "2026-10-20T19:00"
const local = (d: Date | undefined) => (d ? `${localDate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "missing");

describe("scheduleTimes", () => {
  test("spaces posts every N days at the same local time", () => {
    const times = scheduleTimes(3, "2026-12-10", "19:30", 2, at("2026-12-01T10:00"));
    assert.deepEqual(times.map(local), ["2026-12-10 19:30", "2026-12-12 19:30", "2026-12-14 19:30"]);
  });

  test("a first time in the past (or within 5 minutes) moves to the next day", () => {
    assert.equal(local(scheduleTimes(1, "2026-12-01", "10:03", 1, at("2026-12-01T10:00"))[0]), "2026-12-02 10:03");
    assert.equal(local(scheduleTimes(1, "2026-12-01", "10:06", 1, at("2026-12-01T10:00"))[0]), "2026-12-01 10:06");
  });

  test("keeps the time of day across a clock change", () => {
    const times = scheduleTimes(2, "2026-10-24", "19:00", 1, at("2026-10-01T10:00"));
    assert.deepEqual(times.map(local), ["2026-10-24 19:00", "2026-10-25 19:00"]);
  });
});

describe("changeTimes", () => {
  const posts = [
    { id: "a", platform: "instagram" as const, scheduledAt: at("2026-12-10T19:00").toISOString() },
    { id: "b", platform: "tiktok" as const, scheduledAt: at("2026-12-10T19:00").toISOString() },
    { id: "c", platform: "instagram" as const, scheduledAt: at("2026-12-11T09:15").toISOString() },
  ];
  const now = at("2026-12-01T10:00");

  test("shift moves every post by the same days and hours", () => {
    const out = changeTimes(posts, { kind: "shift", days: 2, hours: 3, minutes: 0 }, now);
    assert.deepEqual(
      ["a", "b", "c"].map((id) => local(out.get(id))),
      ["2026-12-12 22:00", "2026-12-12 22:00", "2026-12-13 12:15"],
    );
  });

  test("shift earlier", () => {
    const out = changeTimes(posts, { kind: "shift", days: -1, hours: -2, minutes: 0 }, now);
    assert.equal(local(out.get("a")), "2026-12-09 17:00");
  });

  test("shift by days keeps the time of day across a clock change", () => {
    // Portugal's clocks go back on 25 October 2026: a day later is still 19:00, not 18:00.
    const p = [{ id: "x", platform: "youtube" as const, scheduledAt: at("2026-10-24T19:00").toISOString() }];
    assert.equal(local(changeTimes(p, { kind: "shift", days: 1, hours: 0, minutes: 0 }, at("2026-10-01T10:00")).get("x")), "2026-10-25 19:00");
  });

  test("time keeps each post's day", () => {
    const out = changeTimes(posts, { kind: "time", time: "08:45" }, now);
    assert.deepEqual(
      ["a", "c"].map((id) => local(out.get(id))),
      ["2026-12-10 08:45", "2026-12-11 08:45"],
    );
  });

  test("respace spreads each platform separately, in their current order", () => {
    const out = changeTimes(posts, { kind: "respace", startDate: "2026-12-20", time: "18:00", everyDays: 3 }, now);
    assert.deepEqual(
      ["a", "c", "b"].map((id) => local(out.get(id))),
      ["2026-12-20 18:00", "2026-12-23 18:00", "2026-12-20 18:00"],
    );
  });

  test("every post gets a time", () => {
    for (const kind of ["shift", "time", "respace"] as const) {
      const change =
        kind === "shift"
          ? { kind, days: 1, hours: 0, minutes: 0 }
          : kind === "time"
            ? { kind, time: "10:00" }
            : { kind, startDate: "2026-12-20", time: "10:00", everyDays: 1 };
      assert.equal(changeTimes(posts, change, now).size, posts.length);
    }
  });
});
