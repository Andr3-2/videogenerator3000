import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json([], { status: 404 });
  const parts = await db.select().from(schema.songParts).where(eq(schema.songParts.songId, id)).orderBy(asc(schema.songParts.startMs));
  return Response.json(parts);
}

const Part = z.object({
  name: z.string().trim().min(1).max(60),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(1),
});

// Save a named part of the song, e.g. "Chorus 1".
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const parsed = Part.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.endMs <= parsed.data.startMs) {
    return Response.json({ error: "Give the part a name, and an end after its start." }, { status: 400 });
  }
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  // Two parts with the same times would make a batch over "two" parts use one stretch twice.
  const same = await db.query.songParts.findFirst({
    where: and(eq(schema.songParts.songId, id), eq(schema.songParts.startMs, parsed.data.startMs), eq(schema.songParts.endMs, parsed.data.endMs)),
  });
  if (same) return Response.json({ error: `“${same.name}” already covers exactly this stretch. Move the edges first, or rename it.` }, { status: 409 });
  const [part] = await db.insert(schema.songParts).values({ songId: id, ...parsed.data }).returning();
  return Response.json(part, { status: 201 });
}
