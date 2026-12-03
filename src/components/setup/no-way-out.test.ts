import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The setup guide is followed to the end or skipped: nothing in it may lead elsewhere in the app. Its only way out is
// finishing or skipping (router.push("/")). Links to other sites open in a new tab and are fine.
const files = ["setup-wizard.tsx", "clips-step.tsx", "style-step.tsx"].map((f) => [f, readFileSync(new URL(f, import.meta.url), "utf8")] as const);

test("no links or moves to other pages from the setup guide", () => {
  for (const [name, src] of files) {
    assert.doesNotMatch(src, /<Link\b/, `${name} has a <Link>`);
    assert.doesNotMatch(src, /href=\{?[`"]\//, `${name} links to a page of the app`);
    assert.doesNotMatch(src, /action: \{[^}]*href/, `${name} has a toast with a link`);
    const moves = [...src.matchAll(/router\.(push|replace)\(([^)]*)\)/g)].map((m) => m[2]);
    assert.ok(
      moves.every((to) => to === '"/"'),
      `${name} moves to ${moves.join(", ")}`,
    );
  }
});

test("its embedded pieces are told they're in the setup guide", () => {
  const clips = files.find(([n]) => n === "clips-step.tsx")![1];
  assert.match(clips, /<StockBrowser[^>]*\binSetup\b/);
  assert.match(files[0][1], /<PostingChoice[^>]*\binSetup\b/);
});
