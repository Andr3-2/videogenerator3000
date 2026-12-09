"use client";

import { useEffect, useRef, useState } from "react";
import { karaokeAt, linesIn, type LyricLine } from "@/lib/karaoke";
import { mediaControl, type MediaTarget } from "@/lib/media-target";
import { useMediaTarget } from "@/lib/use-media-target";
import { cn, formatMs } from "@/lib/utils";

/**
 * The lyric line being sung, under a preview's timeline: words already sung, the one being sung lit, the rest to come,
 * and the next line faintly under it. Follows the player itself (an HTML <audio>/<video> or Remotion's player), and
 * redraws only when the line or the word changes. `offsetMs`: where the player's 0 is in the song (a preview of part
 * of it).
 */
export function KaraokeLine({
  lines,
  target,
  offsetMs = 0,
  durationMs,
  className,
}: {
  lines: LyricLine[];
  target: React.RefObject<MediaTarget | null>;
  offsetMs?: number;
  /** Needed for Remotion's player. */
  durationMs?: number;
  className?: string;
}) {
  const el = useMediaTarget(target);
  const [ms, setMs] = useState<number>(offsetMs);
  const shown = useRef("");
  const latest = useRef({ lines, offsetMs });
  useEffect(() => {
    latest.current = { lines, offsetMs };
  });

  useEffect(() => {
    const m = mediaControl(el, durationMs);
    if (!m) return;
    let raf = 0;
    // Set state only when what's shown changes: a new line or a new word.
    const read = () => {
      const now = m.currentMs() + latest.current.offsetMs;
      const at = karaokeAt(latest.current.lines, now);
      const key = at ? `${at.line.lineIndex}:${at.word}` : "";
      if (key !== shown.current) {
        shown.current = key;
        setMs(now);
      }
      return m.isPlaying();
    };
    const loop = () => {
      raf = read() ? requestAnimationFrame(loop) : 0;
    };
    const stop = m.listen(() => {
      if (!raf) loop();
    });
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      stop();
    };
  }, [el, durationMs]);

  const at = karaokeAt(lines, ms);
  if (!at) return <p className={cn("text-center text-sm text-muted-foreground", className)}>No lyrics in this song.</p>;
  return (
    <div className={cn("flex flex-col items-center gap-1 text-center", className)} aria-live="off">
      <p className={cn("flex min-h-8 flex-wrap justify-center gap-x-1.5 text-lg leading-snug", !at.singing && "text-muted-foreground")}>
        {at.line.words.map((w, i) => (
          <span
            key={w.wordIndex}
            className={cn(
              "rounded px-0.5 transition-colors",
              w.isEmphasis && "font-bold",
              i === at.word ? "bg-primary text-primary-foreground" : at.singing && i < at.word ? "text-foreground" : at.singing ? "text-muted-foreground" : "",
            )}
          >
            {w.text}
          </span>
        ))}
      </p>
      {at.next && <p className="truncate text-sm text-muted-foreground/70">{at.next.text}</p>}
    </div>
  );
}

/**
 * The song's lyrics with the lines inside a selected stretch highlighted (cut-off lines marked), the first of them
 * scrolled into view. Clicking a line calls `onLine` (move the selection or the playhead there).
 */
export function LyricsInSelection({
  lines,
  startMs,
  endMs,
  onLine,
  className,
}: {
  lines: LyricLine[];
  startMs: number;
  endMs: number;
  onLine?: (line: LyricLine) => void;
  className?: string;
}) {
  const box = useRef<HTMLOListElement>(null);
  const inside = linesIn(lines, startMs, endMs);
  const state = new Map(inside.map((x) => [x.line.lineIndex, x.coverage]));
  const first = inside[0]?.line.lineIndex;

  // Bring the selection's first line into view inside the list (not the page) when the selection moves.
  useEffect(() => {
    const list = box.current;
    const row = list?.querySelector<HTMLElement>(`[data-line="${first}"]`);
    if (!list || !row) return;
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTo({ top: Math.max(top - 8, 0), behavior: "smooth" });
  }, [first]);

  if (!lines.length) return null;
  const full = inside.filter((x) => x.coverage === "in").length;
  const cut = inside.length - full;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <p className="text-sm">
        <span className="font-medium">Lyrics in the selection</span>{" "}
        <span className="text-muted-foreground">
          {inside.length
            ? `${full} line${full === 1 ? "" : "s"}${cut ? `, ${cut} cut off at an edge` : ""}`
            : "none: the video will have no captions"}
        </span>
      </p>
      <ol ref={box} className="relative max-h-48 overflow-y-auto rounded-md border bg-card p-1 text-sm">
        {lines.map((l) => {
          const c = state.get(l.lineIndex);
          return (
            <li key={l.lineIndex} data-line={l.lineIndex}>
              <button
                type="button"
                onClick={() => onLine?.(l)}
                disabled={!onLine}
                title={c === "partial" ? "Only part of this line is in the selection" : undefined}
                className={cn(
                  "flex w-full items-baseline gap-3 rounded px-2 py-1 text-left disabled:cursor-default",
                  c === "in" ? "bg-yellow-100 text-yellow-950" : c === "partial" ? "bg-yellow-50 text-yellow-950/80 italic" : "text-muted-foreground",
                  onLine && "hover:ring-1 hover:ring-border",
                )}
              >
                <span className="w-10 shrink-0 text-xs tabular-nums opacity-70">{formatMs(l.startMs).split(".")[0]}</span>
                <span className="min-w-0 flex-1">{l.text}</span>
                {c === "partial" && <span className="shrink-0 text-[11px] not-italic opacity-70">cut off</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
