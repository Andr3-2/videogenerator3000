import path from "node:path";
import { access, unlink, writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { BufferChannel } from "@/lib/buffer";
import { getBand, getBandSetting } from "@/lib/bands";
import { dirs, ensureDir, safeDataPath } from "@/lib/storage";
import { streamFile } from "@/lib/stream-file";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const TYPES: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };
const MAX_BYTES = 5 * 1024 * 1024;

async function band(ctx: Ctx) {
  const { id } = await ctx.params;
  return isUuid(id) ? await getBand(id) : null;
}

// The band's logo (a copy kept on this PC).
export async function GET(request: Request, ctx: Ctx) {
  const b = await band(ctx);
  if (!b?.logoPath) return new Response("Not found", { status: 404 });
  const file = safeDataPath(b.logoPath);
  try {
    await access(file);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const ext = path.extname(file);
  const type = Object.entries(TYPES).find(([, e]) => e === ext)?.[0] ?? "image/jpeg";
  return streamFile(request, file, type, { "Cache-Control": "private, max-age=31536000, immutable" }); // the link changes with the file
}

// Set the logo: JSON { avatar } with the picture of one of the band's Buffer channels (downloaded and kept here,
// because those links can expire), or a multipart form with an image "file" (JPEG, PNG, WebP or GIF, up to 5 MB).
export async function POST(request: Request, ctx: Ctx) {
  const b = await band(ctx);
  if (!b) return Response.json({ error: "Band not found." }, { status: 404 });

  let bytes: Buffer;
  let type: string;
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) return Response.json({ error: "Choose an image." }, { status: 400 });
    type = file.type;
    if (!TYPES[type]) return Response.json({ error: "Use a JPEG, PNG, WebP or GIF image." }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ error: "The image is larger than 5 MB." }, { status: 400 });
    bytes = Buffer.from(await file.arrayBuffer());
  } else {
    const { avatar } = ((await request.json().catch(() => null)) ?? {}) as { avatar?: string };
    // Only a picture Buffer reported for this band's channels: the server never fetches any other address.
    const channels = ((await getBandSetting<{ channels: BufferChannel[] }[]>(b.id, "buffer.channels")) ?? []).flatMap((o) => o.channels);
    if (!avatar || !channels.some((c) => c.avatar === avatar)) return Response.json({ error: "Pick one of the band's channel pictures." }, { status: 400 });
    const res = await fetch(avatar).catch(() => null);
    type = (res?.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!res?.ok || !TYPES[type]) return Response.json({ error: "Couldn't download that picture from the platform." }, { status: 502 });
    bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return Response.json({ error: "That picture is too large." }, { status: 400 });
  }

  await ensureDir(dirs.bands);
  const name = `${b.id}-${Date.now()}${TYPES[type]}`;
  await writeFile(path.join(dirs.bands, name), bytes);
  await db
    .update(schema.bands)
    .set({ logoPath: path.join("bands", name) })
    .where(eq(schema.bands.id, b.id));
  if (b.logoPath) await unlink(safeDataPath(b.logoPath)).catch(() => {});
  return Response.json({ logo: `/api/bands/${b.id}/logo?v=${encodeURIComponent(path.join("bands", name))}` });
}

// Remove the logo (the band shows its colour instead).
export async function DELETE(_request: Request, ctx: Ctx) {
  const b = await band(ctx);
  if (!b) return Response.json({ error: "Band not found." }, { status: 404 });
  await db.update(schema.bands).set({ logoPath: null }).where(eq(schema.bands.id, b.id));
  if (b.logoPath) await unlink(safeDataPath(b.logoPath)).catch(() => {});
  return Response.json({ logo: null });
}
