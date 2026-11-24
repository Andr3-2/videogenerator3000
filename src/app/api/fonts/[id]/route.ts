import { rm } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Delete an uploaded font. Styles using it fall back to the default font.
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Font not found." }, { status: 404 });
  const font = await db.query.fonts.findFirst({ where: eq(schema.fonts.id, id) });
  if (!font) return Response.json({ error: "Font not found." }, { status: 404 });
  if (font.isPreset) return Response.json({ error: "Preset fonts can't be deleted." }, { status: 400 });
  await db.delete(schema.fonts).where(eq(schema.fonts.id, id));
  if (font.filePath) await rm(safeDataPath(font.filePath), { force: true });
  return new Response(null, { status: 204 });
}
