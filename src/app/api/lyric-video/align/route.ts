import { spawn } from "node:child_process";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { alignEnvelopes, MIN_MATCHED, onsetEnvelope, pieceFromOffset } from "@/lib/audio-align";
import { safeDataPath } from "@/lib/storage";

const RATE = 8000; // plenty to hear where notes start, and quick to decode

const Body = z.object({ sourceId: z.string().uuid(), songId: z.string().uuid() });

class NoSound extends Error {}

/** Mono samples of a file's sound from ffmpeg (NoSound when it has none). */
function decode(file: string): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"]);
    const chunks: Buffer[] = [];
    let err = "";
    ff.stdout.on("data", (d: Buffer) => chunks.push(d));
    ff.stderr.on("data", (d: Buffer) => (err += d));
    ff.on("error", reject);
    ff.on("close", (code) => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 && /does not contain any stream|matches no streams|Output file #0 does not contain/i.test(err)) return reject(new NoSound());
      if (code !== 0) return reject(new Error(`ffmpeg couldn't read the sound: ${err.trim().split("\n").pop() ?? code}`));
      if (buf.length < 4) return reject(new NoSound());
      resolve(new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.length & ~3))));
    });
  });
}

// Generate video: line the footage up with the song by the video's own sound (when its soundtrack is the song). Answers
// where the video's start falls in the song and the footage piece that puts it there, or why it couldn't.
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose a video and a song first." }, { status: 400 });
  const { sourceId, songId } = parsed.data;
  const [clip, song] = await Promise.all([
    db.query.clips.findFirst({ where: eq(schema.clips.id, sourceId), columns: { originalPath: true, filePath: true, originalDurationMs: true, durationMs: true } }),
    db.query.songs.findFirst({ where: eq(schema.songs.id, songId), columns: { audioPath: true, durationMs: true } }),
  ]);
  if (!clip || !song) return Response.json({ error: "That video or song isn't there any more." }, { status: 404 });
  const videoFile = clip.originalPath ?? clip.filePath;
  if (!videoFile || !song.durationMs) return Response.json({ error: "The video or the song isn't ready yet." }, { status: 409 });

  let video: Float32Array;
  let audio: Float32Array;
  try {
    [video, audio] = await Promise.all([decode(safeDataPath(videoFile)), decode(safeDataPath(song.audioPath))]);
  } catch (err) {
    if (err instanceof NoSound) return Response.json({ error: "This video has no sound to line up with the song." }, { status: 422 });
    throw err;
  }
  const footageMs = clip.originalDurationMs ?? clip.durationMs ?? Math.round((video.length / RATE) * 1000);
  const result = alignEnvelopes(onsetEnvelope(audio, RATE), onsetEnvelope(video, RATE));
  if (!result) return Response.json({ error: "This video is silent, so there's nothing to line up with." }, { status: 422 });
  const percent = Math.round(result.matched * 100);
  if (result.matched < MIN_MATCHED)
    return Response.json(
      { error: `Couldn't find the song in this video's sound (only ${percent}% of it matched). Line it up by hand on the timeline.`, matched: result.matched },
      { status: 422 },
    );
  const piece = pieceFromOffset(result.offsetMs, song.durationMs, footageMs);
  if (!piece) return Response.json({ error: "The video and the song hardly overlap at the matching place." }, { status: 422 });
  return Response.json({ ...result, piece });
}
