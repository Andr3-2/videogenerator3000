import assert from "node:assert/strict";
import { test } from "node:test";
import { isActive, isFocusPage, navFor } from "@/components/shell/nav";
import { setupProgress } from "@/components/shell/status";
import { postingOn } from "@/lib/posting-mode";

const setup = { done: false, songs: 1, styles: 1, clips: 0, stock: false, buffer: false, hosting: false, posting: true };

test("a band that only makes videos has no Posts, Calendar or Dashboard", () => {
  assert.deepEqual(
    navFor(true).map((n) => n.label),
    ["Generate clips", "Generate video", "Library", "Captions", "Songs", "Videos", "Posts", "Calendar", "Dashboard", "Settings"],
  );
  assert.deepEqual(
    navFor(false).map((n) => n.label),
    ["Generate clips", "Generate video", "Library", "Captions", "Songs", "Videos", "Settings"],
  );
});

test("setup progress counts Buffer and video hosting only for a band that posts", () => {
  assert.deepEqual(setupProgress(setup), { done: 2, total: 6 });
  assert.deepEqual(setupProgress({ ...setup, buffer: true, hosting: true }), { done: 4, total: 6 });
  assert.deepEqual(setupProgress({ ...setup, posting: false }), { done: 2, total: 4 });
});

test("posting is on unless the band turned it off", () => {
  assert.equal(postingOn(null), true);
  assert.equal(postingOn(true), true);
  assert.equal(postingOn(false), false);
});

test("only the setup guide hides the menu", () => {
  assert.equal(isFocusPage("/setup"), true);
  assert.equal(isFocusPage("/settings"), false);
  assert.equal(isFocusPage("/setup-something"), false);
  assert.equal(isFocusPage("/"), false);
});

test("each page lights up its menu item", () => {
  assert.equal(isActive("/", "/songs/abc"), true);
  assert.equal(isActive("/", "/videos"), false);
  assert.equal(isActive("/videos", "/batches/abc"), true);
  assert.equal(isActive("/videos", "/videos/abc"), true);
  assert.equal(isActive("/make", "/make"), true);
  assert.equal(isActive("/make", "/maker"), false);
  assert.equal(isActive("/lyric-video", "/lyric-video"), true);
});
