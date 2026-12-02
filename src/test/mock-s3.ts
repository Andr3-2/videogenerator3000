// A stand-in for S3-compatible storage (R2) for tests: path-style API plus a public address, on one local port.
// It checks the access key id in the signature (not the signature itself: signS3 is tested against AWS's examples).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type MockS3 = {
  endpoint: string; // S3 API: <endpoint>/<bucket>/<key>
  publicUrl: string; // public reads: <publicUrl>/<key>
  files: Map<string, { body: Buffer; type: string; at: Date }>;
  close: () => Promise<void>;
};

export async function startMockS3({ bucket = "vg3000-videos", accessKeyId = "goodkey123" } = {}): Promise<MockS3> {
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
      const items = [...files]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, f]) => `<Contents><Key>${k}</Key><LastModified>${f.at.toISOString()}</LastModified></Contents>`)
        .join("");
      res.writeHead(200, { "Content-Type": "application/xml" }).end(`<ListBucketResult>${items}</ListBucketResult>`);
    } else res.writeHead(400).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { endpoint: base, publicUrl: `${base}/public`, files, close: () => new Promise((r) => server.close(() => r())) };
}
