// The only thing the tunnel reaches: signed links to rendered MP4s (for Buffer to download) and a health check.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { verifyVideoPath } from "../src/lib/media-link";
import { safeDataPath } from "../src/lib/storage";

export function startMediaServer(port = Number(process.env.MEDIA_PORT) || 3200) {
  const server = createServer(async (req, res) => {
    try {
      const path = (req.url ?? "/").split("?")[0];
      if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
      if (path === "/health") return void res.writeHead(200, { "Content-Type": "text/plain" }).end("vg3000-media");

      const videoId = await verifyVideoPath(path);
      if (!videoId) return void res.writeHead(404).end();
      const video = await db.query.videos.findFirst({ where: eq(schema.videos.id, videoId), columns: { filePath: true } });
      if (!video?.filePath) return void res.writeHead(404).end();
      const file = safeDataPath(video.filePath);
      const { size } = await stat(file);

      // Byte ranges, for downloaders that fetch in parts.
      const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
      let start = 0;
      let end = size - 1;
      if (range) {
        start = range[1] ? Number(range[1]) : size - Number(range[2]);
        end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start < 0 || start > end || start >= size) return void res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      }
      const headers = {
        "Content-Type": "video/mp4",
        "Content-Length": String(end - start + 1),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      };
      res.writeHead(range ? 206 : 200, headers);
      if (req.method === "HEAD") return void res.end();
      createReadStream(file, { start, end }).pipe(res);
      console.log(`[media] ${videoId} ${range ? `bytes ${start}-${end}` : "whole file"} to ${req.headers["user-agent"]?.slice(0, 40) ?? "?"}`);
    } catch (err) {
      console.error(`[media] ${err instanceof Error ? err.message : err}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.listen(port, () => console.log(`[media] serving signed video links on :${port}`));
  return server;
}
