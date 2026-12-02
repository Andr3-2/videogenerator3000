// A stand-in for S3-compatible storage (R2) for tests: path-style API plus a public address, on one local port.
// It checks the access key id in the signature (not the signature itself: signS3 is tested against AWS's examples).
// Like R2, it refuses uploads without a Content-Length (chunked), and lists at most `pageSize` files per page.
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Hosting } from "@/lib/video-hosting";

export type MockS3 = {
  endpoint: string; // S3 API: <endpoint>/<bucket>/<key>
  publicUrl: string; // public reads: <publicUrl>/<key>
  files: Map<string, { body: Buffer; type: string; at: Date }>;
  /** How many uploads (PUTs) it took, and how many list pages it served. */
  counts: { puts: number; listPages: number };
  close: () => Promise<void>;
};

export async function startMockS3({ bucket = "vg3000-videos", accessKeyId = "goodkey123", pageSize = 1000 } = {}): Promise<MockS3> {
  const counts = { puts: 0, listPages: 0 };
  const files: MockS3["files"] = new Map();
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname.startsWith("/public/")) {
      const f = files.get(decodeURIComponent(url.pathname.slice("/public/".length)));
      if (!f) return void res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": f.type, "Content-Length": f.body.length });
      return void (req.method === "HEAD" ? res.end() : res.end(f.body));
    }
    if (!(req.headers.authorization ?? "").startsWith(`AWS4-HMAC-SHA256 Credential=${accessKeyId}/`))
      return void res.writeHead(403).end("<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>");
    const [, b, ...rest] = url.pathname.split("/");
    if (b !== bucket) return void res.writeHead(404).end("<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist.</Message></Error>");
    const key = rest.map(decodeURIComponent).join("/");
    if (req.method === "PUT") {
      if (req.headers["content-length"] === undefined)
        return void res
          .writeHead(411)
          .end("<Error><Code>MissingContentLength</Code><Message>You must provide the Content-Length HTTP header.</Message></Error>");
      counts.puts++;
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        files.set(key, { body: Buffer.concat(chunks), type: String(req.headers["content-type"] ?? ""), at: new Date() });
        res.writeHead(200).end();
      });
    } else if (req.method === "DELETE") {
      files.delete(key);
      res.writeHead(204).end();
    } else if (req.method === "GET" && !key && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") ?? "";
      // The continuation token is the last key of the previous page (opaque to the client, as with R2).
      const after = Buffer.from(url.searchParams.get("continuation-token") ?? "", "base64url").toString();
      const all = [...files].filter(([k]) => k.startsWith(prefix) && k > after).sort(([a], [b]) => (a < b ? -1 : 1));
      const page = all.slice(0, pageSize);
      const truncated = all.length > pageSize;
      counts.listPages++;
      const items = page
        .map(([k, f]) => `<Contents><Key>${k.replace(/&/g, "&amp;")}</Key><LastModified>${f.at.toISOString()}</LastModified></Contents>`)
        .join("");
      const more = truncated ? `<NextContinuationToken>${Buffer.from(page[page.length - 1][0]).toString("base64url")}</NextContinuationToken>` : "";
      res
        .writeHead(200, { "Content-Type": "application/xml" })
        .end(`<ListBucketResult><IsTruncated>${truncated}</IsTruncated>${items}${more}</ListBucketResult>`);
    } else res.writeHead(400).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { endpoint: base, publicUrl: `${base}/public`, files, counts, close: () => new Promise((r) => server.close(() => r())) };
}

/** Video hosting settings pointing at the stand-in (the bucket and key it accepts by default), with any changes. */
export const mockHosting = (s3: MockS3, change: Partial<Hosting> = {}): Hosting => ({
  endpoint: s3.endpoint,
  bucket: "vg3000-videos",
  region: "auto",
  accessKeyId: "goodkey123",
  secretAccessKey: "s",
  publicUrl: s3.publicUrl,
  ...change,
});

/** A file with these bytes in a new temporary folder, for uploading; returns its path. */
export async function tempVideo(bytes: Buffer, name = "v.mp4") {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "vg-")), name);
  await writeFile(file, bytes);
  return file;
}
