import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { groupPosts, sharedText, type GroupablePost } from "./post-groups";

const post = (id: string, buildId: string | null, platform: GroupablePost["platform"]): GroupablePost & { text: string | null } => ({
  id,
  platform,
  status: "scheduled",
  buildId,
  mode: buildId ? "batch" : null,
  songTitle: buildId ? `Song ${buildId}` : null,
  text: null,
});

describe("groupPosts", () => {
  test("a group per batch in order of first post, platforms in the usual order, posts kept in order", () => {
    const posts = [post("1", "A", "tiktok"), post("2", "B", "youtube"), post("3", "A", "instagram"), post("4", "A", "tiktok"), post("5", null, "youtube")];
    const groups = groupPosts(posts);
    assert.deepEqual(
      groups.map((g) => [g.key, g.count, g.platforms.map((pg) => [pg.platform, pg.posts.map((p) => p.id)])]),
      [
        ["A", 3, [["instagram", ["3"]], ["tiktok", ["1", "4"]]]],
        ["B", 1, [["youtube", ["2"]]]],
        ["none", 1, [["youtube", ["5"]]]],
      ],
    );
    assert.equal(groups[0].songTitle, "Song A");
  });

  test("nothing in, nothing out", () => assert.deepEqual(groupPosts([]), []));
});

describe("sharedText", () => {
  test("the caption when they all have it, null when they differ (missing counts as empty)", () => {
    assert.equal(sharedText([{ text: "a" }, { text: "a" }]), "a");
    assert.equal(sharedText([{ text: null }, { text: "" }]), "");
    assert.equal(sharedText([{ text: "a" }, { text: "b" }]), null);
  });
});
