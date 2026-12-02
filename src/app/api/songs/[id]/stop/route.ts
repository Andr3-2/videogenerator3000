import { and, count, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { statusAfterStop } from "@/lib/download-control";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Stop transcribing or analysing a song. The song goes back to where it was; the analyzer notices its job was
// cleared and stops at its next progress update (anything it saves after that is ignored).
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.analysisStatus !== "transcribing" && song.analysisStatus !== "analysing")
    return Response.json({ error: "This song isn't being processed." }, { status: 409 });
  const [{ words }] = await db.select({ words: count() }).from(schema.songWords).where(eq(schema.songWords.songId, id));
  const next = statusAfterStop(song.analysisStatus, { hasLyrics: Boolean(song.lyricsText?.trim()), hasWords: words > 0 });
  const [row] = await db
    .update(schema.songs)
    .set({ analysisStatus: next, analysisJob: null, analysisStage: null, analysisProgress: 0, analysisError: null, updatedAt: new Date() })
    .where(and(eq(schema.songs.id, id), inArray(schema.songs.analysisStatus, ["transcribing", "analysing"])))
    .returning({ status: schema.songs.analysisStatus });
  if (!row) return Response.json({ error: "This song isn't being processed." }, { status: 409 });
  return Response.json({ status: row.status });
}
