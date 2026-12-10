import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { planBatch } from "@/lib/batch";
import { parseBuildRequest, type BuildCut } from "@/lib/build-request";
import { planCuts } from "@/lib/cut-plan";
import { clipsWithMoods } from "@/lib/moods";
import { enqueueRender } from "@/lib/queue";

const MIN_MS = 3_000;
const MAX_MS = 180_000;

// Start a build: a single video (one render) or a batch of 5-20 different videos (rendered one after another).
export async function POST(request: Request) {
  const parsed = parseBuildRequest(await request.json().catch(() => null));
  if (!parsed.ok) {
    console.warn(`[builds] refused: ${parsed.issues}`);
    return Response.json({ error: parsed.error }, { status: 400 });
  }
  const b = parsed.value;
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
  let planned: { captionStyleId: string; cuts: BuildCut[]; warnings: string[]; part: number }[];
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
