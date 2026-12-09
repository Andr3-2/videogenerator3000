// Lyrics against time, for every timeline that shows a song: which line and word are sung at a moment (the karaoke
// line under a preview), and which lines fall inside a stretch you selected (highlighted in the lyrics).

export type TimedWord = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; isEmphasis?: boolean };
export type LyricLine = { lineIndex: number; startMs: number; endMs: number; text: string; words: TimedWord[] };

/** A word stays lit a moment after it ends, so short words don't flicker. */
export const HOLD_MS = 150;
/** A line stays shown this long after its last word before the next one takes its place early. */
const LEAD_MS = 400;

/** Timed words into lines, in song order, each with its words in order. */
export function lyricLines(words: TimedWord[]): LyricLine[] {
  const map = new Map<number, TimedWord[]>();
  for (const w of words) map.set(w.lineIndex, [...(map.get(w.lineIndex) ?? []), w]);
  return [...map]
    .map(([lineIndex, ws]) => {
      const sorted = [...ws].sort((a, b) => a.wordIndex - b.wordIndex);
      return {
        lineIndex,
        startMs: Math.min(...sorted.map((w) => w.startMs)),
        endMs: Math.max(...sorted.map((w) => w.endMs)),
        text: sorted.map((w) => w.text).join(" "),
        words: sorted,
      };
    })
    .sort((a, b) => a.startMs - b.startMs);
}

/**
 * What to show at `ms`: the line being sung (or the last one, until shortly before the next starts; or the first, before
 * singing begins), the word being sung in it, and the line after. Null when there are no lyrics.
 */
export function karaokeAt(lines: LyricLine[], ms: number) {
  if (!lines.length) return null;
  let i = 0;
  for (let k = 0; k < lines.length; k++) if (lines[k].startMs - LEAD_MS <= ms) i = k;
  const line = lines[i];
  // The latest word that has started and isn't over (a held word gives way to the next as soon as it starts).
  const word = line.words.findLastIndex((w) => ms >= w.startMs && ms < w.endMs + HOLD_MS);
  return { line, next: lines[i + 1] ?? null, word, singing: ms >= line.startMs && ms < line.endMs + HOLD_MS };
}

export type Coverage = "in" | "partial" | "out";

/** How much of a line is inside [startMs, endMs): all of it, some of it (cut off at an edge), or none. */
export function coverage(line: { startMs: number; endMs: number }, startMs: number, endMs: number): Coverage {
  if (line.endMs <= startMs || line.startMs >= endMs) return "out";
  return line.startMs >= startMs && line.endMs <= endMs ? "in" : "partial";
}

/** The lines touching a stretch, with how much of each is inside. */
export function linesIn(lines: LyricLine[], startMs: number, endMs: number) {
  return lines.map((line) => ({ line, coverage: coverage(line, startMs, endMs) })).filter((x) => x.coverage !== "out");
}
