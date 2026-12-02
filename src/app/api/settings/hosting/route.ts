import { connection } from "next/server";
import { maskKey } from "@/lib/settings";
import { hostingFromEnv, testHosting } from "@/lib/video-hosting";

// Settings → Video hosting: what .env sets up (secret masked), and an end-to-end test. Nothing is stored here.
export async function GET() {
  await connection(); // read .env at request time, not at build time
  const { hosting: h, missing } = hostingFromEnv();
  return Response.json({
    hosting: h && { endpoint: h.endpoint, bucket: h.bucket, region: h.region, accessKeyId: maskKey(h.accessKeyId), publicUrl: h.publicUrl },
    missing,
  });
}

// Upload a small file, read it back through the public address, delete it.
export async function POST() {
  const { hosting, missing } = hostingFromEnv();
  if (!hosting) return Response.json({ ok: false, error: missing.length ? `Fill in ${missing.join(", ")} in .env.` : "Not set up in .env yet." });
  const problem = await testHosting(hosting);
  return Response.json(problem ? { ok: false, error: problem } : { ok: true });
}
