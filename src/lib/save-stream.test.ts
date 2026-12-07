import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { saveStream, TooLarge } from "./save-stream";

// Uploads are written to disk as they arrive (no size held in memory), with the limit checked on the way.
const streamOf = (...chunks: number[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      chunks.forEach((n, i) => c.enqueue(new Uint8Array(n).fill(i + 1)));
      c.close();
    },
  });

describe("saveStream", () => {
  let dir: string;
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "save-stream-"));
  });
  after(() => rm(dir, { recursive: true, force: true }));

  test("writes every chunk, in order, and returns the size", async () => {
    const file = path.join(dir, "a.mp4");
    assert.equal(await saveStream(streamOf(3, 2), file, 10), 5);
    assert.deepEqual([...(await readFile(file))], [1, 1, 1, 2, 2]);
  });

  test("no limit by default", async () => {
    assert.equal(await saveStream(streamOf(4000, 4000), path.join(dir, "e.mp4")), 8000);
  });

  test("exactly the limit is fine", async () => {
    assert.equal(await saveStream(streamOf(4, 6), path.join(dir, "b.mp4"), 10), 10);
  });

  test("past the limit: TooLarge, and nothing left behind", async () => {
    await assert.rejects(saveStream(streamOf(6, 6), path.join(dir, "c.mp4"), 10), TooLarge);
    assert.deepEqual(
      (await readdir(dir)).filter((f) => f.startsWith("c.")),
      [],
    );
  });

  test("a broken upload leaves nothing behind", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(4));
        c.error(new Error("connection lost"));
      },
    });
    await assert.rejects(saveStream(broken, path.join(dir, "d.mp4"), 10), /connection lost/);
    assert.deepEqual(
      (await readdir(dir)).filter((f) => f.startsWith("d.")),
      [],
    );
  });
});
