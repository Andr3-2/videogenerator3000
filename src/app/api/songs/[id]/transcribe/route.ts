import { isUuid } from "@/lib/utils";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueueAnalysis } from "@/lib/queue";

type Ctx = { params: Promise<{ id: string }> };

// Auto-transcribe: the analyzer fills the lyrics text box for the artist to review.
export async function POST(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.analysisStatus === "transcribing" || song.analysisStatus === "analysing") {
    return Response.json({ error: "This song is already being processed." }, { status: 409 });
  }
  await db
    .update(schema.songs)
    .set({ analysisStatus: "transcribing", analysisError: null, analysisProgress: 0, analysisStage: "Waiting for the analyzer", updatedAt: new Date() })
    .where(eq(schema.songs.id, id));
  await enqueueAnalysis({ songId: id, kind: "transcribe" });
  return Response.json({ ok: true }, { status: 202 });
}
