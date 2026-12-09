import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { filePeaks } from "@/lib/peaks";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// The song's waveform for the timelines (src/lib/peaks.ts): { perSecond, peaks: 0-255 }. ?track=vocals: the separated
// vocals (the timing editor), else the whole song.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id), columns: { audioPath: true, vocalsPath: true } });
  if (!song) return Response.json({ error: "Song not found." }, { status: 404 });
  const vocals = new URL(request.url).searchParams.get("track") === "vocals";
  if (vocals && !song.vocalsPath) return Response.json({ error: "The vocals track isn't there: analyse the song again." }, { status: 404 });
  try {
    const peaks = await filePeaks(safeDataPath(vocals ? song.vocalsPath! : song.audioPath));
    // The file behind a song doesn't change without a new analysis, so the browser may keep it a while.
    return Response.json(peaks, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't read the audio." }, { status: 500 });
  }
}
