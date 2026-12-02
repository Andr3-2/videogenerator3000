// Video hosting: Buffer has no upload, it downloads each video from a public link. So that nothing on this PC has to be
// reachable from the internet, the worker uploads the MP4 to S3-compatible storage (Cloudflare R2, Backblaze B2, …) right before a post
// goes out, hands Buffer that link, and deletes the copy once the post is live. Nothing on this PC is reachable from
// outside. Requests are signed with AWS Signature V4 using node:crypto, so no SDK is needed.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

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

/** Which .env variables video hosting needs (MEDIA_S3_REGION is optional, "auto" by default). */
export const HOSTING_ENV = ["MEDIA_S3_ENDPOINT", "MEDIA_S3_BUCKET", "MEDIA_S3_ACCESS_KEY_ID", "MEDIA_S3_SECRET_ACCESS_KEY", "MEDIA_S3_PUBLIC_URL"] as const;

/**
 * Video hosting from .env (it sits with the other secrets; both web and worker read the file).
 * Null when none of it is set; `missing` lists what's left to fill when only part is.
 */
export function hostingFromEnv(env: Record<string, string | undefined> = process.env): { hosting: Hosting | null; missing: string[] } {
  const v = (k: string) => env[k]?.trim() ?? "";
  const missing = HOSTING_ENV.filter((k) => !v(k));
  if (missing.length) return { hosting: null, missing: missing.length === HOSTING_ENV.length ? [] : missing };
  const bucket = v("MEDIA_S3_BUCKET");
  return {
    hosting: {
      // Pasted with the bucket at the end, or a trailing slash: both are fine.
      endpoint: v("MEDIA_S3_ENDPOINT")
        .replace(/\/+$/, "")
        .replace(new RegExp(`/${bucket.replace(/[.]/g, "\\.")}$`), ""),
      bucket,
      region: v("MEDIA_S3_REGION") || "auto",
      accessKeyId: v("MEDIA_S3_ACCESS_KEY_ID"),
      secretAccessKey: v("MEDIA_S3_SECRET_ACCESS_KEY"),
      publicUrl: v("MEDIA_S3_PUBLIC_URL").replace(/\/+$/, ""),
    },
    missing: [],
  };
}

export const getHosting = async () => hostingFromEnv().hosting;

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

async function s3(h: Hosting, method: "PUT" | "DELETE" | "GET", url: URL, body?: Buffer, contentType?: string) {
  const headers = signS3(h, method, url, contentType ? { "content-type": contentType } : {}, sha256(body ?? ""));
  return fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(method === "PUT" ? 10 * 60_000 : 30_000) });
}

export async function putObject(h: Hosting, key: string, body: Buffer, contentType: string) {
  const res = await s3(h, "PUT", objectUrl(h, key), body, contentType);
  if (!res.ok) throw await failure(res, "Uploading");
}

export async function deleteObject(h: Hosting, key: string) {
  const res = await s3(h, "DELETE", objectUrl(h, key));
  if (!res.ok && res.status !== 404) throw await failure(res, "Deleting");
}

/** Files under PREFIX, with when they were uploaded (up to 1000, which is far more than this app keeps there). */
export async function listObjects(h: Hosting): Promise<{ key: string; uploadedAt: Date }[]> {
  const url = objectUrl(h);
  url.searchParams.set("list-type", "2");
  url.searchParams.set("prefix", PREFIX);
  const res = await s3(h, "GET", url);
  if (!res.ok) throw await failure(res, "Listing");
  const xml = await res.text();
  return [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    key: (m[1].match(/<Key>([^<]+)<\/Key>/)?.[1] ?? "").replace(/&amp;/g, "&"),
    uploadedAt: new Date(m[1].match(/<LastModified>([^<]+)<\/LastModified>/)?.[1] ?? 0),
  }));
}

/** Upload a rendered video for one post. The name has a random part, so the link can't be guessed. */
export async function uploadVideo(h: Hosting, videoId: string, file: string) {
  const key = `${PREFIX}${videoId}-${randomBytes(12).toString("base64url")}.mp4`;
  await putObject(h, key, await readFile(file), "video/mp4");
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
    return err instanceof Error ? err.message : String(err);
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
