import path from "node:path";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { FONT_TYPES } from "@/lib/fonts";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Serves an uploaded font file to the preview and the renderer.
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const font = await db.query.fonts.findFirst({ where: eq(schema.fonts.id, id) });
  if (!font?.filePath) return new Response("Not found", { status: 404 });
  const data = await readFile(safeDataPath(font.filePath));
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": FONT_TYPES[path.extname(font.filePath).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*", // the renderer loads fonts from another origin
    },
  });
}
