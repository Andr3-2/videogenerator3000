import { parseLyrics } from "@/lib/lyrics";
import { startSongJob } from "@/lib/song-jobs";

type Ctx = { params: Promise<{ id: string }> };

// Analyse: isolate vocals, time each word of the lyrics text, detect beats.
export async function POST(_req: Request, ctx: Ctx) {
  return startSongJob((await ctx.params).id, "analyze", (song) =>
    parseLyrics(song.lyricsText).length ? null : "Paste the lyrics (or auto-transcribe them) first.",
  );
}
