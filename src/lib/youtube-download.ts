// Reading yt-dlp's output when the worker downloads a YouTube video (worker/clips.ts).

/** Videos up to this long are downloaded whole with yt-dlp's own downloader and cut here; longer ones only the part. */
export const WHOLE_MAX_S = 3600;

/** "[download]  36.4% of  163.54MiB at 13.58MiB/s ETA 00:07" → 0.364; any other line → null. */
export function downloadPercent(line: string): number | null {
  const m = line.match(/^\[download\]\s+([\d.]+)%/);
  return m ? Math.min(Number(m[1]) / 100, 1) : null;
}

/** The file yt-dlp printed (--print after_move:filepath), or null when it downloaded nothing (e.g. --match-filter). */
export function savedPath(stdout: string): string | null {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("["));
  return lines.at(-1) ?? null;
}

/** Whether the chosen part is the whole video (YouTube's length is in whole seconds, so allow a second either way). */
export function keepsWhole(startMs: number, endMs: number, durationMs: number) {
  return startMs <= 1000 && endMs >= durationMs - 1000;
}
