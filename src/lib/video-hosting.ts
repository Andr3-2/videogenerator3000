// Video hosting: Buffer has no upload, it downloads each video from a public link. So that nothing on this PC has to be
// reachable from the internet, the worker uploads the MP4 to S3-compatible storage (Cloudflare R2, Backblaze B2, …) right before a post
// goes out, hands Buffer that link, and deletes the copy once the video's posts are live. One upload per video is shared
// by its posts (worker/posting.ts). Requests are signed with AWS Signature V4 using node:crypto, so no SDK is needed.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { errorMessage } from "@/lib/utils";

export type Hosting = {
  /** The S3 API address, e.g. https://<account id>.r2.cloudflarestorage.com (no bucket in it). */
  endpoint: string;
  bucket: string;
  /** "auto" for R2; the bucket's region elsewhere (e.g. eu-central-003 on Backblaze). */
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** The public address files are served from, e.g. https://pub-<id>.r2.dev or your own domain. */
  publicUrl: string;
};

/** Every upload goes under this folder in the bucket, so cleaning up never touches anything else there. */
export const PREFIX = "vg3000/";

/** What video hosting needs, as typed in Settings → Video hosting (region is optional, "auto" by default). */
export type HostingFields = Record<"endpoint" | "bucket" | "region" | "accessKeyId" | "secretAccessKey" | "publicUrl", string | undefined>;
const REQUIRED = ["endpoint", "bucket", "accessKeyId", "secretAccessKey", "publicUrl"] as const;

/** The .env variable behind each field (the app's settings win over these). */
export const HOSTING_ENV = {
  endpoint: "MEDIA_S3_ENDPOINT",
  bucket: "MEDIA_S3_BUCKET",
  accessKeyId: "MEDIA_S3_ACCESS_KEY_ID",
  secretAccessKey: "MEDIA_S3_SECRET_ACCESS_KEY",
  publicUrl: "MEDIA_S3_PUBLIC_URL",
  region: "MEDIA_S3_REGION",
} as const;

/**
 * Video hosting from what was typed or set. Null when none of it is filled in; `missing` lists the fields left to fill
 * when only part is, and `invalid` the addresses that aren't http(s) links.
 */
export function parseHosting(f: Partial<HostingFields>): {
  hosting: Hosting | null;
  missing: (typeof REQUIRED)[number][];
  invalid: ("endpoint" | "publicUrl")[];
} {
  const v = (k: keyof HostingFields) => f[k]?.trim() ?? "";
  const missing = REQUIRED.filter((k) => !v(k));
  if (missing.length) return { hosting: null, missing: missing.length === REQUIRED.length ? [] : missing, invalid: [] };
  const invalid = (["endpoint", "publicUrl"] as const).filter((k) => !/^https?:\/\/[^/\s]+/i.test(v(k)));
  if (invalid.length) return { hosting: null, missing: [], invalid };
  const bucket = v("bucket");
  return {
    hosting: {
      // Pasted with the bucket at the end, or a trailing slash: both are fine.
      endpoint: v("endpoint")
        .replace(/\/+$/, "")
        .replace(new RegExp(`/${bucket.replace(/[.]/g, "\\.")}$`), ""),
      bucket,
      region: v("region") || "auto",
      accessKeyId: v("accessKeyId"),
      secretAccessKey: v("secretAccessKey"),
      publicUrl: v("publicUrl").replace(/\/+$/, ""),
    },
    missing: [],
    invalid: [],
  };
}

/** Video hosting from .env (MEDIA_S3_*), for setups made before it could be set in the app. `missing` names the variables. */
export function hostingFromEnv(env: Record<string, string | undefined> = process.env): { hosting: Hosting | null; missing: string[] } {
  const fields = Object.fromEntries(Object.entries(HOSTING_ENV).map(([k, name]) => [k, env[name]])) as HostingFields;
  const { hosting, missing, invalid } = parseHosting(fields);
  return { hosting, missing: [...missing, ...invalid].map((k) => HOSTING_ENV[k]) };
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
// RFC 3986, as SigV4 wants: encodeURIComponent leaves !'()* alone.
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Sign a request with AWS Signature V4 (service s3). Exported for the test against botocore's signer. */
export function signS3(
  h: Pick<Hosting, "region" | "accessKeyId" | "secretAccessKey">,
  method: string,
  url: URL,
  headers: Record<string, string>,
  payloadHash: string,
  now = new Date(),
) {
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const all: Record<string, string> = { ...headers, host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const names = Object.keys(all)
    .map((k) => k.toLowerCase())
    .sort();
  const lower = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, " ")]));
  const canonicalUri = url.pathname
    .split("/")
    .map((seg) => enc(decodeURIComponent(seg)))
    .join("/");
  const canonicalQuery = [...url.searchParams.entries()]
    .map(([k, v]) => [enc(k), enc(v)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonical = [method, canonicalUri, canonicalQuery, names.map((n) => `${n}:${lower[n]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${h.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${h.secretAccessKey}`, day), h.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return {
    ...all,
    authorization: `AWS4-HMAC-SHA256 Credential=${h.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}

const objectUrl = (h: Hosting, key = "") => new URL(`${h.endpoint.replace(/\/$/, "")}/${enc(h.bucket)}/${key.split("/").map(enc).join("/")}`);

/** The public link for an uploaded file. */
export const publicLink = (h: Hosting, key: string) => `${h.publicUrl.replace(/\/$/, "")}/${key.split("/").map(enc).join("/")}`;

/** Storage's own error message from an S3 XML error body, if there is one. */
async function failure(res: Response, what: string) {
  const body = await res.text().catch(() => "");
  const code = body.match(/<Code>([^<]+)<\/Code>/)?.[1];
  const message = body.match(/<Message>([^<]+)<\/Message>/)?.[1];
  const hint =
    res.status === 403
      ? " Check the access key and secret, and that the key may write to this bucket."
      : res.status === 404
        ? " Check the bucket name and the S3 address."
        : "";
  return new Error(`${what} failed (${res.status}${code ? ` ${code}` : ""}${message ? `: ${message}` : ""}).${hint}`);
}

/** A request body: bytes in memory, or a file streamed from disk (its size and SHA-256 known beforehand). */
type Body = { bytes: Buffer } | { file: string; size: number; sha256: string };

async function s3(h: Hosting, method: "PUT" | "DELETE" | "GET", url: URL, body?: Body, contentType?: string) {
  const extra: Record<string, string> = contentType ? { "content-type": contentType } : {};
  const init: RequestInit & { duplex?: "half" } = { method, signal: AbortSignal.timeout(method === "PUT" ? 10 * 60_000 : 30_000) };
  let hash = sha256("");
  if (body && "file" in body) {
    // Streamed, with its length up front: storage like R2 refuses chunked uploads, and the file never sits in memory.
    extra["content-length"] = String(body.size);
    hash = body.sha256;
    init.body = Readable.toWeb(createReadStream(body.file)) as ReadableStream<Uint8Array>;
    init.duplex = "half";
  } else if (body) {
    hash = sha256(body.bytes);
    init.body = new Uint8Array(body.bytes);
  }
  return fetch(url, { ...init, headers: signS3(h, method, url, extra, hash) });
}

export async function putObject(h: Hosting, key: string, body: Buffer, contentType: string) {
  const res = await s3(h, "PUT", objectUrl(h, key), { bytes: body }, contentType);
  if (!res.ok) throw await failure(res, "Uploading");
}

/** SHA-256 of a file, read as a stream (the signature covers the body; reading it twice beats holding a video in memory). */
async function sha256File(file: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/** Upload a file from disk, streamed. */
export async function putFile(h: Hosting, key: string, file: string, contentType: string) {
  const { size } = await stat(file);
  const res = await s3(h, "PUT", objectUrl(h, key), { file, size, sha256: await sha256File(file) }, contentType);
  if (!res.ok) throw await failure(res, "Uploading");
}

export async function deleteObject(h: Hosting, key: string) {
  const res = await s3(h, "DELETE", objectUrl(h, key));
  if (!res.ok && res.status !== 404) throw await failure(res, "Deleting");
}

/**
 * Delete an upload the app no longer needs, logging (not throwing) when that fails: the hourly sweep removes it later.
 * `who` names what it was for in the log, e.g. "video <id>".
 */
export async function deleteObjectQuietly(h: Hosting, key: string, who: string) {
  try {
    await deleteObject(h, key);
  } catch (err) {
    console.warn(`[posting] ${who}: couldn't delete ${key} from video hosting (${errorMessage(err)}); the sweep will remove it.`);
  }
}

const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** Every file under PREFIX, with when it was uploaded. Storage answers 1,000 at a time; this follows every page. */
export async function listObjects(h: Hosting): Promise<{ key: string; uploadedAt: Date }[]> {
  const out: { key: string; uploadedAt: Date }[] = [];
  let token: string | undefined;
  do {
    const url = objectUrl(h);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("prefix", PREFIX);
    if (token) url.searchParams.set("continuation-token", token);
    const res = await s3(h, "GET", url);
    if (!res.ok) throw await failure(res, "Listing");
    const xml = await res.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g))
      out.push({
        key: unescapeXml(m[1].match(/<Key>([^<]+)<\/Key>/)?.[1] ?? ""),
        uploadedAt: new Date(m[1].match(/<LastModified>([^<]+)<\/LastModified>/)?.[1] ?? 0),
      });
    const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/.test(xml);
    const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1];
    // A truncated page without a token would loop for ever: stop loudly instead of quietly missing files.
    if (truncated && !next) throw new Error("Listing failed: storage said there was more but gave no continuation token.");
    token = truncated ? unescapeXml(next!) : undefined;
  } while (token);
  return out;
}

/** Uploads are kept this long at most, in case one was never cleaned up (worker stopped, delete failed). */
export const HOSTED_MAX_MS = 24 * 3600_000;

/** Which listed files the hourly sweep deletes: the app's own (under PREFIX), over a day old, and not in `keep`. */
export function uploadsToSweep(objects: { key: string; uploadedAt: Date }[], keep: Set<string>, now: Date) {
  return objects.filter((o) => o.key.startsWith(PREFIX) && !keep.has(o.key) && now.getTime() - o.uploadedAt.getTime() >= HOSTED_MAX_MS).map((o) => o.key);
}

/** Upload a rendered video, streamed from disk. The name has a random part, so the link can't be guessed. */
export async function uploadVideo(h: Hosting, videoId: string, file: string) {
  const key = `${PREFIX}${videoId}-${randomBytes(12).toString("base64url")}.mp4`;
  await putFile(h, key, file, "video/mp4");
  return { key, url: publicLink(h, key) };
}

/**
 * Check settings end to end: upload a small file, read it back through the public address, delete it.
 * Returns what went wrong, in words, or null when Buffer will be able to download from it.
 */
export async function testHosting(h: Hosting): Promise<string | null> {
  const key = `${PREFIX}test-${randomBytes(8).toString("hex")}.txt`;
  const text = `vg3000 ${key}`;
  try {
    await putObject(h, key, Buffer.from(text), "text/plain");
  } catch (err) {
    return errorMessage(err);
  }
  try {
    const res = await fetch(publicLink(h, key), { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res) return "The file uploaded, but the public address didn't answer. Check the public URL (for R2: the bucket's Public Development URL, turned on).";
    const got = await res.text();
    if (!res.ok || got !== text)
      return `The file uploaded, but the public address answered ${res.status}${res.ok ? " with something else" : ""}. Check the public URL and that public access is on for the bucket.`;
    return null;
  } finally {
    await deleteObject(h, key).catch(() => {});
  }
}

/**
 * Fetch an uploaded video's public link the way Buffer will, just before handing it over.
 * Catches a public address that's off or wrong, so the post waits instead of failing at Buffer.
 */
export async function checkVideoLink(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15_000) });
    if (res.ok && (res.headers.get("content-type") ?? "").startsWith("video/")) return null;
    return `the link answered ${res.status}${res.ok ? `, not a video (${res.headers.get("content-type") ?? "no type"})` : ""}`;
  } catch (err) {
    return err instanceof Error && err.name === "TimeoutError" ? "the link didn't answer within 15 s" : "the link couldn't be reached";
  }
}
