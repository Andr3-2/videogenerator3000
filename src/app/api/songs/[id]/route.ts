import { isUuid } from "@/lib/utils";
import { rm } from "node:fs/promises";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { parseLyrics, sameWords } from "@/lib/lyrics";
import { songAttachments } from "@/lib/song-attachments";
import { guessedWords } from "@/lib/word-timing";
import { detectSections } from "@/lib/song-sections";
import { safeDataPath } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

const BUSY = new Set(["transcribing", "analysing"]);

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  const [words, beats, parts] = await Promise.all([
    db.select().from(schema.songWords).where(eq(schema.songWords.songId, id)).orderBy(asc(schema.songWords.lineIndex), asc(schema.songWords.wordIndex)),
    db.query.songBeats.findFirst({ where: eq(schema.songBeats.songId, id) }),
    db.select().from(schema.songParts).where(eq(schema.songParts.songId, id)).orderBy(asc(schema.songParts.startMs)),
  ]);
  // `guessed`: saved by the analyzer, or shaped like its gap-filling (songs analysed before it saved that).
  const guessed = guessedWords(words);
  return Response.json({
    ...song,
    words: words.map((w, i) => ({ ...w, guessed: guessed[i] })),
    beats: beats ? { bpm: beats.bpm, beatCount: beats.beatsMs.length, downbeatCount: beats.downbeatsMs.length, downbeatsMs: beats.downbeatsMs } : null,
    parts,
    // The corrected sections, or else the ones found from the timing (shown as bands on the song's timelines).
    sections: song.sections ?? detectSections({ words, lyricsText: song.lyricsText, downbeatsMs: beats?.downbeatsMs ?? [], durationMs: song.durationMs }),
    sectionsEdited: song.sections !== null,
  });
}

const Patch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  language: z.string().trim().min(2).max(10).optional(),
  lyricsText: z.string().max(20000).optional(),
  archived: z.boolean().optional(),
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
  if (input.archived !== undefined) update.archivedAt = input.archived ? (song.archivedAt ?? new Date()) : null;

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

    if (
      stored.length &&
      sameWords(
        stored.map((w) => ({ ...w })),
        newWords,
      )
    ) {
      // Only emphasis marks changed: keep the timings, update the flags.
      await Promise.all(
        newWords.map((w) =>
          db
            .update(schema.songWords)
            .set({ isEmphasis: w.isEmphasis })
            .where(and(eq(schema.songWords.songId, id), eq(schema.songWords.lineIndex, w.lineIndex), eq(schema.songWords.wordIndex, w.wordIndex))),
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

/**
 * Delete a song. ?videos=keep keeps its videos and their MP4s (they can't be re-rendered afterwards);
 * ?videos=delete deletes them too and cancels their scheduled posts. Sent posts keep their numbers either way.
 */
export async function DELETE(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const choice = new URL(request.url).searchParams.get("videos");
  if (choice !== "keep" && choice !== "delete") {
    return Response.json({ error: "Say whether to keep or delete the song's videos." }, { status: 400 });
  }
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (BUSY.has(song.analysisStatus)) {
    return Response.json({ error: "Wait until the current analysis has finished." }, { status: 409 });
  }
  const attached = await songAttachments(id);
  if (attached.rendering > 0) {
    return Response.json({ error: "Wait until this song's videos have finished rendering." }, { status: 409 });
  }

  const videoFiles: string[] = [];
  await db.transaction(async (tx) => {
    if (choice === "keep") {
      // The builds outlive the song (song_id becomes empty), so remember its title on them.
      await tx.update(schema.builds).set({ songTitle: song.title }).where(eq(schema.builds.songId, id));
    } else {
      const rows = await tx
        .select({ id: schema.videos.id, filePath: schema.videos.filePath })
        .from(schema.videos)
        .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
        .where(eq(schema.builds.songId, id));
      for (const r of rows) if (r.filePath) videoFiles.push(r.filePath);
      const videoIds = rows.map((r) => r.id);
      if (videoIds.length) {
        // Posts that haven't gone out yet are cancelled; sent ones stay for the dashboard.
        await tx.delete(schema.posts).where(and(inArray(schema.posts.videoId, videoIds), inArray(schema.posts.status, ["scheduled", "failed"])));
      }
      await tx.delete(schema.builds).where(eq(schema.builds.songId, id)); // takes its videos with it
    }
    await tx.delete(schema.songs).where(eq(schema.songs.id, id)); // takes words, beats and parts with it
  });

  // Free the disk space: the song, its vocals and (when asked) the MP4s.
  const files = [song.audioPath, song.vocalsPath, ...videoFiles].filter((f): f is string => Boolean(f));
  await Promise.all(files.map((f) => rm(safeDataPath(f), { force: true }).catch(() => undefined)));
  return new Response(null, { status: 204 });
}
