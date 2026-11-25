import { isUuid } from "@/lib/utils";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueueAnalysis } from "@/lib/queue";
import { parseLyrics } from "@/lib/lyrics";

type Ctx = { params: Promise<{ id: string }> };

// Analyse: isolate vocals, time each word of the lyrics text, detect beats.
export async function POST(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.analysisStatus === "transcribing" || song.analysisStatus === "analysing") {
    return Response.json({ error: "This song is already being processed." }, { status: 409 });
  }
  if (!parseLyrics(song.lyricsText).length) {
    return Response.json({ error: "Paste the lyrics (or auto-transcribe them) first." }, { status: 400 });
  }
  await db
    .update(schema.songs)
    .set({ analysisStatus: "analysing", analysisError: null, analysisProgress: 0, analysisStage: "Waiting for the analyzer", updatedAt: new Date() })
    .where(eq(schema.songs.id, id));
  await enqueueAnalysis({ songId: id, kind: "analyze" });
  return Response.json({ ok: true }, { status: 202 });
}
