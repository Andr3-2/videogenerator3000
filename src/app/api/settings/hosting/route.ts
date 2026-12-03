import { connection } from "next/server";
import { z } from "zod";
import { hostingState } from "@/lib/hosting-settings";
import { maskKey, setSetting } from "@/lib/settings";
import { parseHosting, testHosting } from "@/lib/video-hosting";

// Settings → Video hosting (shared by every band): set here and saved in the settings table, else read from .env
// (MEDIA_S3_*). Answers with the secret never sent back and the access key masked.

const LABEL = { endpoint: "S3 address", bucket: "bucket", accessKeyId: "access key ID", secretAccessKey: "secret access key", publicUrl: "public address" };

async function state() {
  await connection(); // read .env at request time, not at build time
  const { hosting: h, source, envMissing } = await hostingState();
  return {
    hosting: h && { endpoint: h.endpoint, bucket: h.bucket, region: h.region, accessKeyId: maskKey(h.accessKeyId), publicUrl: h.publicUrl },
    source,
    envMissing,
  };
}

export async function GET() {
  return Response.json(await state());
}

const Put = z.object({
  endpoint: z.string().max(400),
  bucket: z.string().max(200),
  region: z.string().max(100).optional(),
  // Both left empty keep the ones in use (saved here or in .env): the page never gets them back.
  accessKeyId: z.string().max(400).optional(),
  secretAccessKey: z.string().max(400).optional(),
  publicUrl: z.string().max(400),
});

// Save: tested first (a small file is uploaded, read back through the public address and deleted), saved only if that works.
export async function PUT(request: Request) {
  const body = Put.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Those settings aren't valid." }, { status: 400 });
  const typed = { accessKeyId: body.data.accessKeyId?.trim(), secretAccessKey: body.data.secretAccessKey?.trim() };
  const current = typed.accessKeyId && typed.secretAccessKey ? null : (await hostingState()).hosting;
  const { hosting, missing, invalid } = parseHosting({
    ...body.data,
    accessKeyId: typed.accessKeyId || current?.accessKeyId,
    secretAccessKey: typed.secretAccessKey || current?.secretAccessKey,
  });
  if (!hosting) {
    const error = invalid.length
      ? `The ${invalid.map((k) => LABEL[k]).join(" and ")} must be a link starting with https://.`
      : `Fill in the ${(missing.length ? missing : (Object.keys(LABEL) as (keyof typeof LABEL)[])).map((k) => LABEL[k]).join(", ")}.`;
    return Response.json({ error }, { status: 400 });
  }
  const problem = await testHosting(hosting);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  await setSetting("video.hosting", hosting);
  return Response.json(await state());
}

// Forget what was saved here (.env, if set, is used again).
export async function DELETE() {
  await setSetting("video.hosting", null);
  return Response.json(await state());
}

// Test what's in use now.
export async function POST() {
  const { hosting, envMissing } = await hostingState();
  if (!hosting)
    return Response.json({ ok: false, error: envMissing.length ? `Fill in ${envMissing.join(", ")} in .env, or set it up here.` : "Not set up yet." });
  const problem = await testHosting(hosting);
  return Response.json(problem ? { ok: false, error: problem } : { ok: true });
}
