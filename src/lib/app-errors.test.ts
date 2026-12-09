import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addError, currentErrors, dismissErrors, errorReport, ignorable, isApi, reportError, unexpectedResponse } from "./app-errors";

describe("app errors", () => {
  test("a repeat is counted, not shown again; at most 5 kept", () => {
    let list = addError([], { title: "Server error", message: "GET /api/status failed" }, 1);
    list = addError(list, { title: "Server error", message: "GET /api/status failed" }, 2);
    assert.equal(list.length, 1);
    assert.equal(list[0].count, 2);
    assert.equal(list[0].at, 2);
    for (let i = 0; i < 10; i++) list = addError(list, { title: "Bug", message: `m${i}` }, 3);
    assert.equal(list.length, 5);
    assert.equal(list[4].message, "m9");
  });

  test("browser noise is ignored", () => {
    assert.equal(ignorable("Script error."), true);
    assert.equal(ignorable("ResizeObserver loop completed with undelivered notifications."), true);
    assert.equal(ignorable("AbortError: The user aborted a request."), true);
    assert.equal(ignorable("Cannot read properties of undefined (reading 'id')"), false);
  });

  test("only the app's own API, and only 5xx without an explanation", () => {
    assert.equal(unexpectedResponse("/api/songs", 500, "Internal Server Error"), true);
    assert.equal(unexpectedResponse("/api/songs", 500, ""), true);
    assert.equal(unexpectedResponse("/api/clips", 507, JSON.stringify({ error: "The disk is full." })), false);
    assert.equal(unexpectedResponse("/api/songs", 400, "bad"), false);
    assert.equal(unexpectedResponse("https://elsewhere.example/api/x", 500, ""), false);
    assert.equal(unexpectedResponse("/songs/1", 500, ""), false);
    assert.equal(isApi("/api/videos?x=1"), true);
  });

  test("the store tells listeners and can be cleared", () => {
    dismissErrors();
    reportError({ title: "Bug in the page", message: "x is not a function" });
    reportError({ title: "Ignored", message: "Script error." });
    assert.equal(currentErrors().length, 1);
    dismissErrors();
    assert.equal(currentErrors().length, 0);
  });

  test("the copied report says what, where and how often", () => {
    const text = errorReport({ title: "Server error", message: "POST /api/builds: 500", details: "stack", at: 0, count: 3 }, "/make");
    assert.match(text, /^Server error: POST \/api\/builds: 500\nstack\nPage: \/make\nTime: 1970-01-01T00:00:00.000Z\nHappened 3 times$/);
  });
});
