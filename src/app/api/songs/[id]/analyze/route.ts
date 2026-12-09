import { lineTimesProblem } from "@/lib/lyrics-file";
import { parseLyrics } from "@/lib/lyrics";
import { startSongJob } from "@/lib/song-jobs";

type Ctx = { params: Promise<{ id: string }> };

// Analyse: isolate vocals, time each word of the lyrics text, detect beats.
// Body (optional): { lineTimes: [{ startMs, endMs }] }, one per lyric line, from an imported subtitle or LRC file
// ("Use the file's timing"): the analyzer then spreads each line's words over its time instead of listening for them.
export async function POST(req: Request, ctx: Ctx) {
  const body = (await req.json().catch(() => null)) as { lineTimes?: unknown } | null;
  const lineTimes = body?.lineTimes;
  return startSongJob(
    (await ctx.params).id,
    "analyze",
    (song) => {
      const words = parseLyrics(song.lyricsText);
      if (!words.length) return "Paste the lyrics (or auto-transcribe them) first.";
      if (lineTimes === undefined) return null;
      return lineTimesProblem(new Set(words.map((w) => w.lineIndex)).size, lineTimes);
    },
    lineTimes === undefined ? {} : { lineTimes: lineTimes as { startMs: number; endMs: number }[] },
  );
}
