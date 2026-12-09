import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { checkPieces, LyricVideoInput, lyricRange, piecesForVideo } from "@/lib/lyric-video";
import { enqueueRender } from "@/lib/queue";

// Start a lyric video (src/lib/lyric-video.ts): a stretch of the song with pieces of one library video laid on it
// (song time), captions in one style. One build with one video.
export async function POST(request: Request) {
  const parsed = LyricVideoInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a video, a song, where the footage goes and a caption style." }, { status: 400 });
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

  const range = lyricRange(song.durationMs, b.songStartMs, b.songEndMs);
  if (!range.ok) return Response.json({ error: range.error }, { status: 400 });
  const wrong = checkPieces(b.pieces, song.durationMs, footageMs);
  if (wrong) return Response.json({ error: wrong }, { status: 400 });
  const songEndMs = b.songStartMs + range.durationMs;
  const pieces = piecesForVideo(b.pieces, b.songStartMs, songEndMs);
  if (!pieces.length) return Response.json({ error: "No footage falls inside the part of the song the video covers." }, { status: 400 });

  const { build, video } = await db.transaction(async (tx) => {
    const [build] = await tx
      .insert(schema.builds)
      .values({
        bandId: song.bandId,
        songId: song.id,
        songTitle: song.title,
        partId: null,
        startMs: b.songStartMs,
        endMs: songEndMs,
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
          durationMs: range.durationMs,
          cuts: [],
          captionStyleId: b.captionStyleId,
          startMs: b.songStartMs,
          endMs: songEndMs,
          background: { sourceId: source.id, fromMs: pieces[0].footageMs, pieces, songPieces: b.pieces },
        },
        overlayWarnings: [],
      })
      .returning({ id: schema.videos.id });
    return { build, video };
  });
  await enqueueRender({ videoId: video.id });
  return Response.json({ buildId: build.id, videoId: video.id, durationMs: range.durationMs }, { status: 201 });
}
