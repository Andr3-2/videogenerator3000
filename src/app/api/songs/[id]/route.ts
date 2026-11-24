import { isUuid } from "@/lib/utils";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { parseLyrics, sameWords } from "@/lib/lyrics";

type Ctx = { params: Promise<{ id: string }> };

const BUSY = new Set(["transcribing", "analysing"]);

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  const [words, beats, parts] = await Promise.all([
    db
      .select()
      .from(schema.songWords)
      .where(eq(schema.songWords.songId, id))
      .orderBy(asc(schema.songWords.lineIndex), asc(schema.songWords.wordIndex)),
    db.query.songBeats.findFirst({ where: eq(schema.songBeats.songId, id) }),
    db.select().from(schema.songParts).where(eq(schema.songParts.songId, id)).orderBy(asc(schema.songParts.startMs)),
  ]);
  return Response.json({
    ...song,
    words,
    beats: beats ? { bpm: beats.bpm, beatCount: beats.beatsMs.length, downbeatCount: beats.downbeatsMs.length } : null,
    parts,
  });
}

const Patch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  language: z.string().trim().min(2).max(10).optional(),
  lyricsText: z.string().max(20000).optional(),
});

export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const parsed = Patch.safeParse(await request.json());
  if (!parsed.success) return Response.json({ error: "Invalid input." }, { status: 400 });
  const input = parsed.data;

  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });

  const update: Partial<typeof schema.songs.$inferInsert> = { updatedAt: new Date() };
  if (input.title) update.title = input.title;
  if (input.language) update.language = input.language;

  if (input.lyricsText !== undefined && input.lyricsText !== song.lyricsText) {
    if (BUSY.has(song.analysisStatus)) {
      return Response.json({ error: "Wait until the current analysis has finished." }, { status: 409 });
    }
    update.lyricsText = input.lyricsText;
    if (!song.lyricsSource) update.lyricsSource = "pasted";

    const newWords = parseLyrics(input.lyricsText);
    const stored = await db
      .select()
      .from(schema.songWords)
      .where(eq(schema.songWords.songId, id))
      .orderBy(asc(schema.songWords.lineIndex), asc(schema.songWords.wordIndex));

    if (stored.length && sameWords(stored.map((w) => ({ ...w })), newWords)) {
      // Only emphasis marks changed: keep the timings, update the flags.
      await Promise.all(
        newWords.map((w) =>
          db
            .update(schema.songWords)
            .set({ isEmphasis: w.isEmphasis })
            .where(
              and(
                eq(schema.songWords.songId, id),
                eq(schema.songWords.lineIndex, w.lineIndex),
                eq(schema.songWords.wordIndex, w.wordIndex),
              ),
            ),
        ),
      );
    } else if (stored.length) {
      // The words themselves changed: the old timings no longer fit.
      await db.delete(schema.songWords).where(eq(schema.songWords.songId, id));
      update.analysisStatus = "awaiting_review";
    } else if ((song.analysisStatus === "uploaded" || song.analysisStatus === "failed") && input.lyricsText.trim()) {
      update.analysisStatus = "awaiting_review";
    }
  }

  const [saved] = await db.update(schema.songs).set(update).where(eq(schema.songs.id, id)).returning();
  return Response.json(saved);
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  await db.delete(schema.songs).where(eq(schema.songs.id, id));
  // The audio files stay on disk for now; a cleanup job can remove orphans later.
  return new Response(null, { status: 204 });
}
