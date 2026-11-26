import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { bandJson, getBand, listBands } from "@/lib/bands";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  postText: z.string().max(1500).nullable().optional(),
  // Archive: hidden from the picker, its scheduled posts wait; nothing is deleted. false restores it.
  archived: z.boolean().optional(),
});

// Change a band: name, colour, default post text, or archive / restore it.
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const band = isUuid(id) ? await getBand(id) : null;
  if (!band) return Response.json({ error: "Band not found." }, { status: 404 });
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those changes aren't valid." }, { status: 400 });
  const { archived, postText, ...rest } = parsed.data;
  if (archived && !band.archivedAt && (await listBands()).length <= 1) {
    return Response.json({ error: "This is the only band: add another before archiving it." }, { status: 409 });
  }
  const [updated] = await db
    .update(schema.bands)
    .set({
      ...rest,
      ...(postText !== undefined ? { postText: postText?.trim() || null } : {}),
      ...(archived !== undefined ? { archivedAt: archived ? (band.archivedAt ?? new Date()) : null } : {}),
    })
    .where(eq(schema.bands.id, id))
    .returning();
  return Response.json(bandJson(updated));
}
