import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { enqueueAnalysis } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Put = z.object({
  // New times for some words; they count as checked.
  words: z
    .array(
      z.object({ lineIndex: z.number().int().min(0), wordIndex: z.number().int().min(0), startMs: z.number().int().min(0), endMs: z.number().int().min(1) }),
    )
    .max(5000),
  // Lines checked without changing their times.
  checkedLines: z.array(z.number().int().min(0)).max(2000).default([]),
});

// The timing editor saves: words with new times, and lines marked as checked. Videos rendered later use the new times.
export async function PUT(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const parsed = Put.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those timings aren't valid." }, { status: 400 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.analysisStatus !== "ready") return Response.json({ error: "Wait until the song is analysed." }, { status: 409 });
  const { words, checkedLines } = parsed.data;
  if (words.some((w) => w.endMs <= w.startMs || (song.durationMs && w.startMs > song.durationMs)))
    return Response.json({ error: "A word ends before it starts, or starts after the song ends." }, { status: 400 });

  await db.transaction(async (tx) => {
    for (const w of words) {
      await tx
        .update(schema.songWords)
        .set({ startMs: w.startMs, endMs: w.endMs, guessed: false })
        .where(and(eq(schema.songWords.songId, id), eq(schema.songWords.lineIndex, w.lineIndex), eq(schema.songWords.wordIndex, w.wordIndex)));
    }
    for (const line of checkedLines) {
      await tx
        .update(schema.songWords)
        .set({ guessed: false })
        .where(and(eq(schema.songWords.songId, id), eq(schema.songWords.lineIndex, line)));
    }
  });
  return Response.json({ ok: true });
}

const Realign = z.object({ lineIndex: z.number().int().min(0), startMs: z.number().int().min(0), endMs: z.number().int().min(1) });

// "Re-align this line": the analyzer re-times one line within the stretch given (a few seconds of work). The song
// stays ready; its `realign` field shows how it went, and the editor polls it.
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const parsed = Realign.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.endMs - parsed.data.startMs < 300) return Response.json({ error: "Choose a longer stretch." }, { status: 400 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.analysisStatus !== "ready" || !song.vocalsPath) return Response.json({ error: "Wait until the song is analysed." }, { status: 409 });
  if (song.realign && (song.realign.status === "queued" || song.realign.status === "running"))
    return Response.json({ error: "A line is already being re-aligned." }, { status: 409 });
  const { lineIndex, startMs, endMs } = parsed.data;
  await db
    .update(schema.songs)
    .set({ realign: { lineIndex, status: "queued" } })
    .where(eq(schema.songs.id, id));
  await enqueueAnalysis({ songId: id, kind: "realign", lineIndex, startMs, endMs });
  return Response.json({ ok: true }, { status: 202 });
}
