import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { checkForUpdate, CURRENT_VERSION, resetUpdateCache } from "@/lib/updates";

// GitHub is stubbed: global fetch answers for raw.githubusercontent.com.
const realFetch = globalThis.fetch;
let calls: string[] = [];
function github(files: Record<string, string | number>) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const name = Object.keys(files).find((f) => url.endsWith(`/${f}`));
    const body = name ? files[name] : 404;
    return typeof body === "number" ? new Response("", { status: body }) : new Response(body, { status: 200 });
  }) as typeof fetch;
}
const bump = (v: string) => v.replace(/^(\d+)\.(\d+)\.\d+$/, (_, a, b) => `${a}.${Number(b) + 1}.0`);

describe("checkForUpdate", () => {
  beforeEach(() => {
    resetUpdateCache();
    calls = [];
    delete process.env.UPDATE_CHECK;
    delete process.env.GITHUB_TOKEN;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("a newer version on GitHub, with its changes", async () => {
    const next = bump(CURRENT_VERSION);
    github({ "package.json": JSON.stringify({ version: next }), "CHANGELOG.md": `## ${next} — 2027-01-01\n- Shiny\n\n## ${CURRENT_VERSION}\n- Old\n` });
    const info = await checkForUpdate();
    assert.equal(info.latest?.version, next);
    assert.deepEqual(
      info.latest?.changes.map((r) => r.version),
      [next],
    );
    assert.equal(info.error, null);
    assert.ok(calls[0].startsWith("https://raw.githubusercontent.com/Andr3-2/videogenerator3000/main/"));
  });

  test("same version: nothing to update, and the changelog isn't fetched", async () => {
    github({ "package.json": JSON.stringify({ version: CURRENT_VERSION }) });
    const info = await checkForUpdate();
    assert.equal(info.latest, null);
    assert.equal(calls.length, 1);
  });

  test("checks at most every 6 hours unless forced", async () => {
    github({ "package.json": JSON.stringify({ version: CURRENT_VERSION }) });
    const t = Date.now();
    await checkForUpdate(false, t);
    await checkForUpdate(false, t + 5 * 3600_000);
    assert.equal(calls.length, 1);
    await checkForUpdate(true, t + 5 * 3600_000);
    await checkForUpdate(false, t + 12 * 3600_000);
    assert.equal(calls.length, 3);
  });

  test("a private repository without a token says what to do", async () => {
    github({});
    const info = await checkForUpdate();
    assert.equal(info.latest, null);
    assert.match(info.error ?? "", /isn't public.*GITHUB_TOKEN/);
  });

  test("sends the token when there is one", async () => {
    process.env.GITHUB_TOKEN = "t0ken";
    let auth = "";
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
      auth = new Headers(init?.headers).get("authorization") ?? "";
      return new Response(JSON.stringify({ version: CURRENT_VERSION }));
    }) as typeof fetch;
    await checkForUpdate();
    assert.equal(auth, "Bearer t0ken");
  });

  test("UPDATE_CHECK=off never asks GitHub", async () => {
    process.env.UPDATE_CHECK = "off";
    github({});
    const info = await checkForUpdate();
    assert.equal(calls.length, 0);
    assert.equal(info.checkedAt, null);
    assert.equal(info.current, CURRENT_VERSION);
    assert.ok(info.changelog.length > 0, "this install's own changelog is still there");
  });
});
