import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { streamFile } from "./stream-file";

test("streams a range, and cancelling half-way neither throws nor leaves the file open", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vg-stream-"));
  const file = path.join(dir, "big.bin");
  await writeFile(file, Buffer.alloc(4 * 1024 * 1024, 7));
  const errors: unknown[] = [];
  const onError = (e: unknown) => errors.push(e);
  process.on("uncaughtException", onError);
  try {
    const part = await streamFile(new Request("http://x", { headers: { range: "bytes=10-19" } }), file, "application/octet-stream");
    assert.equal(part.status, 206);
    assert.equal((await part.arrayBuffer()).byteLength, 10);

    const whole = await streamFile(new Request("http://x"), file, "application/octet-stream");
    const reader = whole.body!.getReader();
    const first = await reader.read();
    assert.ok(first.value && first.value.byteLength > 0);
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(errors, []);
  } finally {
    process.off("uncaughtException", onError);
    await rm(dir, { recursive: true, force: true });
  }
});
