// Save an upload to disk as it arrives, so a big video never sits in memory (reading the whole request first held
// every byte, which is why uploads stopped at 1 GB). Written to `<file>.part` and renamed once complete, so a broken
// or refused upload never leaves a file that looks finished.
import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

export class TooLarge extends Error {
  constructor() {
    super("The upload is larger than allowed.");
  }
}

/** Write `body` to `file`, stopping with TooLarge once it passes `maxBytes` (no limit by default). Returns the bytes written. */
export async function saveStream(body: ReadableStream<Uint8Array>, file: string, maxBytes = Infinity): Promise<number> {
  const part = `${file}.part`;
  let bytes = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      if (bytes > maxBytes) return done(new TooLarge());
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as WebReadableStream<Uint8Array>), limit, createWriteStream(part));
    await rename(part, file);
    return bytes;
  } catch (err) {
    await rm(part, { force: true });
    throw err;
  }
}
