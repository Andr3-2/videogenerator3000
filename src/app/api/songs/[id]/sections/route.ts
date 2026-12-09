import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { MAX_LABEL, MAX_SECTIONS, sectionsProblem } from "@/lib/song-sections";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  sections: z
    .array(z.object({ label: z.string().trim().min(1).max(MAX_LABEL), startMs: z.number().int().min(0), endMs: z.number().int().min(0) }))
    .min(1)
    .max(MAX_SECTIONS),
});

// Save the song's sections as corrected on its page. They must cover the song from 0:00 to its end without gaps.
export async function PUT(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: `Give every section a name of up to ${MAX_LABEL} characters, and times.` }, { status: 400 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id), columns: { durationMs: true } });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (!song.durationMs) return Response.json({ error: "Analyse the song first." }, { status: 409 });
  const problem = sectionsProblem(parsed.data.sections, song.durationMs);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  await db.update(schema.songs).set({ sections: parsed.data.sections, updatedAt: new Date() }).where(eq(schema.songs.id, id));
  return Response.json({ ok: true });
}

// Back to the detected sections.
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  await db.update(schema.songs).set({ sections: null, updatedAt: new Date() }).where(eq(schema.songs.id, id));
  return Response.json({ ok: true });
}
