import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { LyricVideoInput, lyricLength } from "@/lib/lyric-video";
import { enqueueRender } from "@/lib/queue";

// Start a lyric video (src/lib/lyric-video.ts): a library video as the whole background from footageStartMs, the song
// from songStartMs, captions in one style, until the song or the footage ends. One build with one video.
export async function POST(request: Request) {
  const parsed = LyricVideoInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a video, a song, both start points and a caption style." }, { status: 400 });
  const b = parsed.data;

  const [song, source, style] = await Promise.all([
    db.query.songs.findFirst({ where: eq(schema.songs.id, b.songId) }),
    db.query.clips.findFirst({ where: eq(schema.clips.id, b.sourceId) }),
    db.query.captionStyles.findFirst({ where: eq(schema.captionStyles.id, b.captionStyleId), columns: { id: true } }),
  ]);
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  if (song.archivedAt) return Response.json({ error: "Restore the song before making a video from it." }, { status: 409 });
  if (song.analysisStatus !== "ready" || !song.durationMs) return Response.json({ error: "Analyse the song before making a video." }, { status: 409 });
  if (!source) return Response.json({ error: "That video is no longer in the library." }, { status: 404 });
  const footageMs = source.originalDurationMs ?? source.durationMs;
  if (source.status !== "done" || !source.originalPath || !footageMs)
    return Response.json({ error: "Wait until the video has finished processing." }, { status: 409 });
  if (!style) return Response.json({ error: "That caption style no longer exists." }, { status: 404 });

  const length = lyricLength({ songMs: song.durationMs, songStartMs: b.songStartMs, footageMs, footageStartMs: b.footageStartMs });
  if (!length.ok) return Response.json({ error: length.error }, { status: 400 });

  const { build, video } = await db.transaction(async (tx) => {
    const [build] = await tx
      .insert(schema.builds)
      .values({
        bandId: song.bandId,
        songId: song.id,
        songTitle: song.title,
        partId: null,
        startMs: length.songStartMs,
        endMs: length.songEndMs,
        mode: "lyric",
        moodIds: [],
        captionStyleIds: [b.captionStyleId],
        pacing: "steady",
        status: "running",
      })
      .returning();
    const [video] = await tx
      .insert(schema.videos)
      .values({
        buildId: build.id,
        index: 1,
        spec: {
          durationMs: length.durationMs,
          cuts: [],
          captionStyleId: b.captionStyleId,
          startMs: length.songStartMs,
          endMs: length.songEndMs,
          background: { sourceId: source.id, fromMs: b.footageStartMs },
        },
        overlayWarnings: [],
      })
      .returning({ id: schema.videos.id });
    return { build, video };
  });
  await enqueueRender({ videoId: video.id });
  return Response.json({ buildId: build.id, videoId: video.id, durationMs: length.durationMs, endsWith: length.endsWith }, { status: 201 });
}
