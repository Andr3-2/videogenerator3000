import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { BATCH_SIZES, planBatch } from "@/lib/batch";
import { planCuts } from "@/lib/cut-plan";
import { clipsWithMoods } from "@/lib/moods";
import { enqueueRender } from "@/lib/queue";

const MIN_MS = 3_000;
const MAX_MS = 180_000;

const Cut = z.object({ clipId: z.uuid(), fromMs: z.number().int().min(0), toMs: z.number().int().min(1), clipOffsetMs: z.number().int().min(0) });
const Common = {
  songId: z.uuid(),
  partId: z.uuid().nullable(),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(1),
  moodIds: z.array(z.uuid()).max(50).default([]),
  pacing: z.enum(["steady", "smart", "energy"]).default("smart"),
};
const Build = z.discriminatedUnion("mode", [
  z.object({
    ...Common,
    mode: z.literal("single"),
    singleMode: z.enum(["auto", "step"]),
    captionStyleId: z.uuid(),
    overlayWarnings: z.array(z.string().max(300)).max(50).default([]),
    // The plan the preview showed (from /api/builds/plan); planned again here if missing.
    cuts: z.array(Cut).max(500).optional(),
  }),
  z.object({
    ...Common,
    mode: z.literal("batch"),
    batchSize: z.union(BATCH_SIZES.map((n) => z.literal(n)) as [z.ZodLiteral<5>, z.ZodLiteral<10>, z.ZodLiteral<15>, z.ZodLiteral<20>]),
    captionStyleIds: z.array(z.uuid()).min(1).max(20),
    // Several saved parts: the videos take them in turn. Without it, the batch uses startMs-endMs.
    parts: z
      .array(z.object({ partId: z.uuid().nullable(), startMs: z.number().int().min(0), endMs: z.number().int().min(1) }))
      .min(1)
      .max(20)
      .optional(),
    // Measured in the browser for each part and style (it needs the fonts): "<part index>:<style id>" → warnings.
    overlayWarnings: z.record(z.string(), z.array(z.string().max(300)).max(50)).default({}),
  }),
]);

// Start a build: a single video (one render) or a batch of 5-20 different videos (rendered one after another).
export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = Build.safeParse(raw && !raw.mode ? { ...raw, mode: "single" } : raw);
  if (!parsed.success) return Response.json({ error: "Those build settings aren't valid." }, { status: 400 });
  const b = parsed.data;
  const parts = b.mode === "batch" && b.parts?.length ? b.parts : [{ partId: b.partId, startMs: b.startMs, endMs: b.endMs }];
  if (parts.some((p) => p.endMs - p.startMs < MIN_MS || p.endMs - p.startMs > MAX_MS)) {
    return Response.json({ error: "Every part must be between 3 seconds and 3 minutes long." }, { status: 400 });
  }
  const length = parts[0].endMs - parts[0].startMs;
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, b.songId) });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.archivedAt) return Response.json({ error: "Restore the song before making a video from it." }, { status: 409 });
  if (song.analysisStatus !== "ready") return Response.json({ error: "Analyse the song before making a video." }, { status: 409 });
  if (song.durationMs && parts.some((p) => p.endMs > song.durationMs! + 50)) return Response.json({ error: "A part ends after the song does." }, { status: 400 });
  const partRows = await db.select({ id: schema.songParts.id, name: schema.songParts.name }).from(schema.songParts).where(eq(schema.songParts.songId, b.songId));
  const partName = (id: string | null) => partRows.find((r) => r.id === id)?.name ?? null;

  const styleIds = b.mode === "single" ? [b.captionStyleId] : [...new Set(b.captionStyleIds)];
  const found = await db.select({ id: schema.captionStyles.id }).from(schema.captionStyles).where(inArray(schema.captionStyles.id, styleIds));
  if (found.length !== styleIds.length) return Response.json({ error: "A caption style you chose no longer exists." }, { status: 404 });

  const pool = b.moodIds.length ? await clipsWithMoods(b.moodIds) : [];
  const beats = await db.query.songBeats.findFirst({ where: eq(schema.songBeats.songId, b.songId) });
  const downbeatsOf = (p: { startMs: number; endMs: number }) =>
    (beats?.downbeatsMs ?? []).map((d) => d - p.startMs).filter((d) => d >= 0 && d <= p.endMs - p.startMs);
  const downbeats = downbeatsOf(parts[0]);

  // What each video will be.
  let planned: { captionStyleId: string; cuts: z.infer<typeof Cut>[]; warnings: string[]; part: number }[];
  if (b.mode === "single") {
    // Keep the previewed plan if all its clips still exist, else plan again from the moods.
    const ids = new Set(pool.map((c) => c.id));
    let cuts = b.moodIds.length ? (b.cuts ?? []) : [];
    if (b.moodIds.length && (!cuts.length || cuts.some((c) => !ids.has(c.clipId) || c.toMs > length))) {
      cuts = planCuts(length, downbeats, pool, Math.random, { pacing: b.pacing });
    }
    planned = [{ captionStyleId: b.captionStyleId, cuts, warnings: b.overlayWarnings, part: 0 }];
  } else {
    const warnings = b.overlayWarnings;
    planned = planBatch({
      size: b.batchSize,
      styleIds,
      parts: parts.map((p) => ({ durationMs: p.endMs - p.startMs, downbeatsMs: downbeatsOf(p) })),
      pool,
      pacing: b.pacing,
    }).map((v) => ({ ...v, warnings: warnings[`${v.part}:${v.captionStyleId}`] ?? warnings[v.captionStyleId] ?? [] }));
  }

  const { build, videos } = await db.transaction(async (tx) => {
    const [build] = await tx
      .insert(schema.builds)
      .values({
        bandId: song.bandId, // the song's band, whichever band is picked
        songId: b.songId,
        songTitle: song.title,
        partId: parts.length === 1 ? parts[0].partId : null,
        startMs: parts[0].startMs,
        endMs: parts[0].endMs,
        mode: b.mode,
        singleMode: b.mode === "single" ? b.singleMode : null,
        batchSize: b.mode === "batch" ? b.batchSize : null,
        moodIds: b.moodIds,
        captionStyleIds: styleIds,
        pacing: b.pacing,
        status: "running",
      })
      .returning();
    const videos = await tx
      .insert(schema.videos)
      .values(
        planned.map((v, i) => ({
          buildId: build.id,
          index: i + 1,
          spec: {
            durationMs: parts[v.part].endMs - parts[v.part].startMs,
            cuts: v.cuts,
            captionStyleId: v.captionStyleId,
            startMs: parts[v.part].startMs,
            endMs: parts[v.part].endMs,
            partId: parts[v.part].partId,
            partName: partName(parts[v.part].partId),
          },
          overlayWarnings: v.warnings,
        })),
      )
      .returning({ id: schema.videos.id });
    // The song remembers these choices for its next build.
    await tx
      .update(schema.songs)
      .set({
        lastBuild: {
          ...song.lastBuild,
          partId: parts[0].partId ?? undefined,
          partIds: parts.map((p) => p.partId).filter((x): x is string => Boolean(x)),
          mode: b.mode,
          ...(b.mode === "single" ? { singleMode: b.singleMode } : { batchSize: b.batchSize }),
          captionStyleIds: styleIds,
          moodIds: b.moodIds,
          pacing: b.pacing,
        },
        updatedAt: new Date(),
      })
      .where(eq(schema.songs.id, b.songId));
    return { build, videos };
  });

  // The render worker takes one at a time, in this order.
  for (const v of videos) await enqueueRender({ videoId: v.id });
  return Response.json({ buildId: build.id, videoId: videos[0].id, videoIds: videos.map((v) => v.id) }, { status: 201 });
}
