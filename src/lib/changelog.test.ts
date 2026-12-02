import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import pkg from "../../package.json";
import { compareVersions, parseChangelog, releasesSince } from "@/lib/changelog";

const SAMPLE = `# Changelog
Intro text is ignored.

## 1.2.0 — 2026-12-10
### New
- Thing one
- Thing two that wraps
  onto a second line
### Fixed
- A bug

## v1.1.0
- Untitled section item

## 1.0.0 - 2026-11-01
`;

describe("parseChangelog", () => {
  const r = parseChangelog(SAMPLE);
  test("one release per heading, newest first, with dates when given", () => {
    assert.deepEqual(
      r.map((x) => [x.version, x.date]),
      [
        ["1.2.0", "2026-12-10"],
        ["1.1.0", null],
        ["1.0.0", "2026-11-01"],
      ],
    );
  });
  test("subsections, items and wrapped lines", () => {
    assert.deepEqual(r[0].sections, [
      { title: "New", items: ["Thing one", "Thing two that wraps onto a second line"] },
      { title: "Fixed", items: ["A bug"] },
    ]);
    assert.deepEqual(r[1].sections, [{ title: null, items: ["Untitled section item"] }]);
    assert.deepEqual(r[2].sections, []);
  });
});

test("compareVersions compares numerically, ignoring a leading v", () => {
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.ok(compareVersions("1.0.0", "v1.0.1") < 0);
  assert.equal(compareVersions("v2.3.4", "2.3.4"), 0);
});

test("releasesSince lists only newer releases", () => {
  assert.deepEqual(
    releasesSince(parseChangelog(SAMPLE), "1.0.0").map((x) => x.version),
    ["1.2.0", "1.1.0"],
  );
});

test("this repo's CHANGELOG.md has an entry for package.json's version, at the top", () => {
  const releases = parseChangelog(readFileSync("CHANGELOG.md", "utf8"));
  assert.equal(releases[0]?.version, pkg.version, "bump package.json and add a CHANGELOG.md section together");
  assert.ok(
    releases[0].sections.some((s) => s.items.length),
    "the newest release lists its changes",
  );
});
