import path from "node:path";
import { access } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { DATA_DIR } from "@/lib/storage";
import { streamFile } from "@/lib/stream-file";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska", ".avi": "video/x-msvideo" };

// The clip's original file, before it was made vertical: used to choose where to cut it.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id), columns: { originalPath: true } });
  if (!clip?.originalPath) return new Response("Not found", { status: 404 });
  const file = path.join(DATA_DIR, clip.originalPath);
  try {
    await access(file);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  return streamFile(request, file, TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", { "Cache-Control": "no-cache" });
}
