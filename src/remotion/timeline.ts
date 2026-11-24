// Pure timing and placement logic for captions. Shared by the composition and the safe-zone check.
import type { CaptionSettings } from "@/lib/caption-settings";

export type CaptionWord = {
  text: string;
  startMs: number; // relative to the start of the video
  endMs: number;
  lineIndex: number;
  isEmphasis: boolean;
};

export type CaptionLine = { index: number; words: CaptionWord[]; startMs: number; endMs: number };

/** How long a line stays up after its last word when the next line is far away. */
export const LINE_HOLD_MS = 700;

export function groupLines(words: CaptionWord[]): CaptionLine[] {
  const byLine = new Map<number, CaptionWord[]>();
  for (const w of words) {
    const list = byLine.get(w.lineIndex) ?? [];
    list.push(w);
    byLine.set(w.lineIndex, list);
  }
  return [...byLine.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, ws]) => {
      const sorted = [...ws].sort((a, b) => a.startMs - b.startMs);
      return { index, words: sorted, startMs: sorted[0].startMs, endMs: sorted[sorted.length - 1].endMs };
    });
}

/** The line on screen at time t, or -1. A line shows from its first word until the next line starts (or a short hold). */
export function currentLineAt(lines: CaptionLine[], t: number): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startMs <= t) {
      const next = lines[i + 1];
      const until = next ? Math.min(next.startMs, lines[i].endMs + LINE_HOLD_MS) : lines[i].endMs + LINE_HOLD_MS;
      return t < until ? i : -1;
    }
  }
  return -1;
}

/** Index of the latest word in the line that has started by time t (-1 before the first). */
export function activeWordAt(line: CaptionLine, t: number): number {
  let active = -1;
  line.words.forEach((w, i) => {
    if (w.startMs <= t) active = i;
  });
  return active;
}

/** Positions used when each line moves, as fractions of the frame (centre of the caption block). */
export const MOVING_POSITIONS: { x: number; y: number }[] = [
  // x stays at or left of centre: the apps' buttons are on the right.
  { x: 0.5, y: 0.34 },
  { x: 0.45, y: 0.58 },
  { x: 0.5, y: 0.44 },
  { x: 0.46, y: 0.62 },
  { x: 0.47, y: 0.27 },
  { x: 0.5, y: 0.52 },
];

export function linePosition(style: CaptionSettings, lineOrder: number): { x: number; y: number } {
  if (style.motion.placement === "moves") return MOVING_POSITIONS[lineOrder % MOVING_POSITIONS.length];
  return { x: 0.5, y: style.motion.positionY };
}

export const FRAME = { width: 1080, height: 1920, fps: 30 };
/** Captions wrap inside this share of the frame width: centred, that keeps them clear of every app's button column. */
export const MAX_TEXT_WIDTH = 0.66;

/** Lorem-free sample lyrics with made-up timings, used when no song is picked. */
export function sampleWords(): CaptionWord[] {
  const lines = ["Turn the *lights* down low", "We were made for the *night*", "Hold on, don't let *go*", "Till the city *burns* bright"];
  const out: CaptionWord[] = [];
  let t = 400;
  lines.forEach((line, lineIndex) => {
    for (const raw of line.split(/\s+/)) {
      const isEmphasis = /^\*.+\*$/.test(raw);
      const text = isEmphasis ? raw.slice(1, -1) : raw;
      const len = 260 + text.length * 35 + (isEmphasis ? 250 : 0);
      out.push({ text, startMs: t, endMs: t + len, lineIndex, isEmphasis });
      t += len + 40;
    }
    t += 500;
  });
  return out;
}
