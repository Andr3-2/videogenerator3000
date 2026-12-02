import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pushFailed } from "./push-result";

describe("pushFailed", () => {
  test("a clean push passes", () => {
    assert.equal(pushFailed(0, "[✓] Pulling schema from database...\n[✓] Changes applied"), false);
    assert.equal(pushFailed(0, "[i] No changes detected"), false);
  });

  test("a push stopped on a question fails even when it exits 0", () => {
    const out = "[✓] Pulling schema from database...\nError: Interactive prompts require a TTY terminal (process.stdin.isTTY ...)";
    assert.equal(pushFailed(0, out), true);
  });

  test("a non-zero exit fails", () => {
    assert.equal(pushFailed(1, ""), true);
    assert.equal(pushFailed(null, ""), true);
  });
});
