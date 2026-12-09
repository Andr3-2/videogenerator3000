import { createReadStream, type ReadStream } from "node:fs";
import { stat } from "node:fs/promises";

/**
 * A file stream for a Response. Unlike Readable.toWeb, it stops quietly when the browser cancels (players do on every
 * seek), instead of throwing "Controller is already closed" as an uncaught exception.
 */
export function webStream(file: ReadStream): ReadableStream<Uint8Array> {
  let done = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      file.on("data", (chunk) => {
        if (done) return;
        controller.enqueue(typeof chunk === "string" ? new TextEncoder().encode(chunk) : new Uint8Array(chunk));
        if ((controller.desiredSize ?? 1) <= 0) file.pause();
      });
      file.on("end", () => {
        if (done) return;
        done = true;
        controller.close();
      });
      file.on("error", (err) => {
        if (done) return;
        done = true;
        controller.error(err);
      });
    },
    pull() {
      file.resume();
    },
    cancel() {
      done = true;
      file.destroy();
    },
  });
}

/** Streams a file with Range support, so players can seek. */
export async function streamFile(request: Request, file: string, type: string, extra: Record<string, string> = {}) {
  const { size } = await stat(file);
  const base = { "Content-Type": type, "Accept-Ranges": "bytes", ...extra };
  const range = request.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  if (range && (range[1] || range[2])) {
    // "bytes=-500" means the last 500 bytes.
    const start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const body = webStream(createReadStream(file, { start, end }));
    return new Response(body, {
      status: 206,
      headers: { ...base, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` },
    });
  }
  const body = webStream(createReadStream(file));
  return new Response(body, { headers: { ...base, "Content-Length": String(size) } });
}
