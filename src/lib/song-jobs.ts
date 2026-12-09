// Starting the analyzer on a song (POST /api/songs/[id]/transcribe and /analyze): the checks and the queueing are the
// same for both jobs.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueueAnalysis } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Song = typeof schema.songs.$inferSelect;
const STATUS = { transcribe: "transcribing", analyze: "analysing" } as const;

/**
 * Queue a transcribe or analyze job for a song and mark it waiting. Answers 404 for no such song, 409 while one of
 * its jobs runs, and 400 with the message `check` returns when the song isn't ready for this job.
 */
export async function startSongJob(
  id: string,
  kind: keyof typeof STATUS,
  check?: (song: Song) => string | null,
  extra: { lineTimes?: { startMs: number; endMs: number }[] } = {},
): Promise<Response> {
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.analysisStatus === "transcribing" || song.analysisStatus === "analysing") {
    return Response.json({ error: "This song is already being processed." }, { status: 409 });
  }
  const problem = check?.(song);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  const token = randomUUID();
  await db
    .update(schema.songs)
    .set({
      analysisStatus: STATUS[kind],
      analysisError: null,
      analysisProgress: 0,
      analysisStage: "Waiting for the analyzer",
      analysisJob: token,
      updatedAt: new Date(),
    })
    .where(eq(schema.songs.id, id));
  await enqueueAnalysis({ songId: id, kind, token, ...extra });
  return Response.json({ ok: true }, { status: 202 });
}
