// Lyrics files for the song page: "Import from a file" reads subtitles (.srt, .vtt), synced lyrics (.lrc) or plain text;
// "Export lyrics" writes them (see the end of this file).
// On import only the words are kept, one caption line per line: the analysis times every word against the singing itself.

export const LYRICS_FILE_TYPES = ".srt,.vtt,.lrc,.txt";
/** Bigger than any song's lyrics, with room to spare. */
export const LYRICS_FILE_MAX_BYTES = 1024 * 1024;

const TIMECODE = /-->/;
const LRC_TIME = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;
const LRC_TIMES = new RegExp(LRC_TIME.source, "g");
const LRC_META = /^\[(?:ar|ti|al|au|by|length|offset|re|ve|#):.*\]$/i;

/** Remove formatting: HTML-like tags (<i>, <font>, <00:01.000> karaoke times) and SSA tags ({\an8}). */
const clean = (line: string) =>
  line
    .replace(/<[^>]*>/g, "")
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The lyric lines in a file's text; the format is told from its content, so a wrongly named file still works. */
export function lyricsFromFile(raw: string): string[] {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  let out: string[];
  if (lines.some((l) => TIMECODE.test(l))) {
    // Subtitles: skip the WEBVTT header and NOTE/STYLE blocks, cue numbers or ids, and timing lines.
    out = [];
    const blocks = text.split(/\n\s*\n/);
    for (const block of blocks) {
      const rows = block.split("\n").map((r) => r.trim()).filter(Boolean);
      if (!rows.length || /^(WEBVTT|NOTE|STYLE|REGION)\b/.test(rows[0])) continue;
      const at = rows.findIndex((r) => TIMECODE.test(r));
      if (at < 0) continue; // no timing: not a cue
      out.push(...rows.slice(at + 1).map(clean));
    }
  } else if (lines.some((l) => LRC_TIME.test(l.trim()) && l.trim().startsWith("["))) {
    out = lines.filter((l) => !LRC_META.test(l.trim())).map((l) => clean(l.replace(LRC_TIMES, "")));
  } else {
    out = lines.map(clean);
  }
  // Drop empty lines, and a line repeated straight after itself (karaoke files show a line again as it fills in).
  return out.filter((l, i) => l && l !== out[i - 1]);
}

// ---------- The file's timing ("Use the file's timing") ----------
// Subtitles time each cue, LRC each line's start. When the analyzer can't time the words well, the song can be timed
// from these instead: the analyzer spreads each line's words over its time (analyzer/pipeline.py,
// words_from_line_times).

export type LineTime = { startMs: number; endMs: number };
/** How long an LRC line lasts at most when the next line is far away (LRC only says when lines start). */
export const LRC_LINE_MAX_MS = 8_000;

/** "01:02:03,456", "02:03.456", "02:03" (SRT, WebVTT) to ms; NaN when it isn't a time. */
function cueTime(t: string): number {
  const m = t.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return NaN;
  const [, h, min, sec, frac] = m;
  return ((Number(h ?? 0) * 60 + Number(min)) * 60 + Number(sec)) * 1000 + (frac ? Number(frac.padEnd(3, "0")) : 0);
}
/** "[02:03.45]" to ms. */
function lrcTime(tag: string): number {
  const m = tag.match(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/);
  return m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 + (m[3] ? Number(m[3].padEnd(3, "0")) : 0) : NaN;
}

/**
 * The lyric lines of a subtitle or LRC file with each line's time; null for a file without times (plain text).
 * A cue of several rows shares its time between them by length. A line repeated straight after itself (karaoke files)
 * becomes one line lasting both. LRC lines end where the next starts (an empty timed line ends the one before), at
 * most LRC_LINE_MAX_MS later.
 */
export function timedLyricsFromFile(raw: string): { lines: string[]; times: LineTime[] } | null {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const rows = text.split("\n");
  const entries: { text: string; startMs: number; endMs: number }[] = [];
  if (rows.some((l) => TIMECODE.test(l))) {
    for (const block of text.split(/\n\s*\n/)) {
      const r = block
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (!r.length || /^(WEBVTT|NOTE|STYLE|REGION)\b/.test(r[0])) continue;
      const at = r.findIndex((x) => TIMECODE.test(x));
      if (at < 0) continue;
      const [from, to = ""] = r[at].split("-->");
      const start = cueTime(from);
      const end = cueTime(to.trim().split(/\s+/)[0]); // WebVTT cue settings may follow the end time
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const parts = r
        .slice(at + 1)
        .map(clean)
        .filter(Boolean);
      const total = parts.reduce((n, p) => n + p.length, 0);
      let t = start;
      for (const p of parts) {
        const len = ((end - start) * p.length) / total;
        entries.push({ text: p, startMs: Math.round(t), endMs: Math.round(t + len) });
        t += len;
      }
    }
  } else if (rows.some((l) => LRC_TIME.test(l.trim()) && l.trim().startsWith("["))) {
    const marks: { text: string; at: number }[] = [];
    for (const l of rows) {
      const line = l.trim();
      if (LRC_META.test(line)) continue;
      const words = clean(line.replace(LRC_TIMES, ""));
      for (const tag of line.match(LRC_TIMES) ?? []) {
        const at = lrcTime(tag);
        if (Number.isFinite(at)) marks.push({ text: words, at });
      }
    }
    marks.sort((a, b) => a.at - b.at);
    marks.forEach((m, i) => {
      if (!m.text) return; // an empty timed line only marks where the one before ends
      const next = marks[i + 1]?.at ?? Infinity;
      entries.push({ text: m.text, startMs: m.at, endMs: Math.min(next, m.at + LRC_LINE_MAX_MS) });
    });
  } else {
    return null;
  }
  const merged: typeof entries = [];
  for (const e of entries) {
    const last = merged[merged.length - 1];
    if (last && last.text === e.text && e.startMs - last.endMs < 1000) last.endMs = Math.max(last.endMs, e.endMs);
    else merged.push({ ...e });
  }
  if (!merged.length) return null;
  return { lines: merged.map((e) => e.text), times: merged.map(({ startMs, endMs }) => ({ startMs, endMs })) };
}

/** What's wrong with line times sent to "Analyse" for lyrics of `lineCount` lines, or null. */
export function lineTimesProblem(lineCount: number, times: unknown): string | null {
  if (!Array.isArray(times) || times.length !== lineCount) return "The file's times don't match the lyrics' lines: import the file again.";
  for (const t of times) {
    const ok = t && typeof t === "object" && Number.isInteger(t.startMs) && Number.isInteger(t.endMs) && t.startMs >= 0 && t.endMs > t.startMs && t.endMs < 24 * 3_600_000;
    if (!ok) return "Some of the file's times aren't valid.";
  }
  return null;
}

/** The file's line times moved by `offsetMs` (a file timed to a video whose song starts earlier or later). */
export function shiftTimes(times: LineTime[], offsetMs: number): LineTime[] {
  return times.map((t) => ({ startMs: Math.max(Math.round(t.startMs + offsetMs), 0), endMs: Math.max(Math.round(t.endMs + offsetMs), 1) }));
}

// ---------- Export (the song page's "Export lyrics") ----------
// One caption line per subtitle cue / LRC line, timed from the song's saved word timing (first word's start to last
// word's end). Plain text needs no timing.

export type LyricsExportFormat = "srt" | "vtt" | "lrc" | "txt";
export const LYRICS_EXPORT_FORMATS: { format: LyricsExportFormat; label: string; timed: boolean }[] = [
  { format: "srt", label: "Subtitles (.srt)", timed: true },
  { format: "vtt", label: "Web subtitles (.vtt)", timed: true },
  { format: "lrc", label: "Synced lyrics (.lrc)", timed: true },
  { format: "txt", label: "Plain text (.txt)", timed: false },
];

type ExportWord = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number };
export type TimedLine = { text: string; startMs: number; endMs: number };

/** The caption lines, in order, with their times. */
export function timedLines(words: ExportWord[]): TimedLine[] {
  const byLine = new Map<number, ExportWord[]>();
  for (const w of words) byLine.set(w.lineIndex, [...(byLine.get(w.lineIndex) ?? []), w]);
  return [...byLine.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, ws]) => {
      ws.sort((a, b) => a.wordIndex - b.wordIndex);
      return { text: ws.map((w) => w.text).join(" "), startMs: ws[0].startMs, endMs: Math.max(...ws.map((w) => w.endMs)) };
    });
}

const pad = (n: number, width = 2) => String(Math.floor(n)).padStart(width, "0");
/** hh:mm:ss + separator + mmm (SRT uses a comma, WebVTT a dot). */
function clock(ms: number, sep: "," | ".") {
  const t = Math.max(Math.round(ms), 0);
  return `${pad(t / 3_600_000)}:${pad((t / 60_000) % 60)}:${pad((t / 1000) % 60)}${sep}${pad(t % 1000, 3)}`;
}
/** [mm:ss.xx] (minutes can pass 99 for very long files). */
function lrcClock(ms: number) {
  const cs = Math.max(Math.round(ms / 10), 0);
  return `[${pad(cs / 6000)}:${pad((cs / 100) % 60)}.${pad(cs % 100)}]`;
}

export function toSrt(lines: TimedLine[]) {
  return lines.map((l, i) => `${i + 1}\r\n${clock(l.startMs, ",")} --> ${clock(l.endMs, ",")}\r\n${l.text}\r\n`).join("\r\n");
}
export function toVtt(lines: TimedLine[]) {
  return `WEBVTT\n\n${lines.map((l) => `${clock(l.startMs, ".")} --> ${clock(l.endMs, ".")}\n${l.text}\n`).join("\n")}`;
}
export function toLrc(lines: TimedLine[], title?: string) {
  const head = title ? `[ti:${title.replace(/[\[\]\r\n]/g, "")}]\n` : "";
  return head + lines.map((l) => `${lrcClock(l.startMs)}${l.text}`).join("\n") + "\n";
}

/**
 * The file for a song's lyrics: timed formats need timed words; plain text uses them too when there are some (the
 * lines as analysed), otherwise the lyrics as typed. Null when there's nothing to export in that format.
 */
export function lyricsExport(
  format: LyricsExportFormat,
  song: { title: string; words: ExportWord[]; lyricsText: string | null },
): { name: string; type: string; body: string } | null {
  const lines = timedLines(song.words);
  const base = song.title.replace(/[\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim() || "lyrics";
  if (format === "txt") {
    const text = lines.length ? lines.map((l) => l.text).join("\n") : (song.lyricsText ?? "").trim();
    return text ? { name: `${base}.txt`, type: "text/plain", body: `${text}\n` } : null;
  }
  if (!lines.length) return null;
  if (format === "srt") return { name: `${base}.srt`, type: "application/x-subrip", body: toSrt(lines) };
  if (format === "vtt") return { name: `${base}.vtt`, type: "text/vtt", body: toVtt(lines) };
  return { name: `${base}.lrc`, type: "text/plain", body: toLrc(lines, song.title) };
}
