"use client";

import { useRef } from "react";
import { sectionKind, type SectionKind, type SongSection } from "@/lib/song-sections";
import { cn, formatMs } from "@/lib/utils";

/** Each kind of section's colour, the same on every timeline. */
export const SECTION_COLOR: Record<SectionKind, string> = {
  intro: "bg-secondary text-muted-foreground border-border",
  outro: "bg-secondary text-muted-foreground border-border",
  verse: "bg-sky-100 text-sky-950 border-sky-300",
  "pre-chorus": "bg-yellow-100 text-yellow-950 border-yellow-300",
  chorus: "bg-amber-200 text-amber-950 border-amber-300",
  bridge: "bg-emerald-100 text-emerald-950 border-emerald-300",
  instrumental: "bg-card text-muted-foreground border-dashed border-border",
  other: "bg-red-100 text-red-950 border-red-300",
};

/**
 * A song's sections as coloured bands across the full width of its container (which can be a zoomed timeline's
 * scrolling content). Clicking a band calls `onSection` (Shift-click is passed on, to extend a selection). With
 * `onEdge`, the edges between bands can be dragged (the song page, where sections are corrected).
 */
export function SectionBar({
  sections,
  durationMs,
  onSection,
  onEdge,
  selected,
  current,
  className,
}: {
  sections: SongSection[];
  durationMs: number;
  onSection?: (index: number, e: React.MouseEvent) => void;
  /** Dragging the edge before section `index` to `ms`. */
  onEdge?: (index: number, ms: number) => void;
  /** A stretch to mark: the bands inside it are outlined. */
  selected?: { startMs: number; endMs: number } | null;
  /** The band being edited or played, outlined strongly. */
  current?: number;
  className?: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const pct = (ms: number) => `${(ms / durationMs) * 100}%`;
  const msAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * durationMs;
  };
  if (!durationMs || !sections.length) return null;
  return (
    <div ref={bar} className={cn("relative h-7 select-none", className)} role="group" aria-label="Song sections">
      {sections.map((s, i) => {
        const inside = selected && s.startMs >= selected.startMs - 50 && s.endMs <= selected.endMs + 50;
        return (
          <button
            key={`${i}-${s.startMs}`}
            type="button"
            title={`${s.label}: ${formatMs(s.startMs)} – ${formatMs(s.endMs)}`}
            aria-label={`${s.label}, ${formatMs(s.startMs)} to ${formatMs(s.endMs)}`}
            aria-pressed={onSection ? Boolean(inside) : undefined}
            disabled={!onSection}
            onClick={(e) => {
              e.stopPropagation();
              onSection?.(i, e);
            }}
            className={cn(
              "absolute inset-y-0 overflow-hidden rounded-sm border px-1 text-left text-[11px] font-medium whitespace-nowrap disabled:cursor-default",
              SECTION_COLOR[sectionKind(s.label)],
              onSection && "hover:brightness-95",
              inside && "ring-2 ring-foreground ring-inset",
              current === i && "outline-2 outline-foreground",
            )}
            style={{ left: pct(s.startMs), width: `calc(${pct(s.endMs - s.startMs)} - 1px)` }}
          >
            {s.label}
          </button>
        );
      })}
      {onEdge &&
        sections.slice(1).map((s, k) => (
          <span
            key={`edge-${k}`}
            role="separator"
            aria-label={`Edge between ${sections[k].label} and ${s.label}`}
            className="absolute inset-y-0 z-10 w-2 -translate-x-1/2 cursor-ew-resize rounded bg-foreground/0 hover:bg-foreground/30"
            style={{ left: pct(s.startMs) }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const el = e.currentTarget;
              el.setPointerCapture(e.pointerId);
              const move = (ev: PointerEvent) => onEdge(k + 1, msAt(ev.clientX));
              const up = () => {
                el.removeEventListener("pointermove", move);
                el.removeEventListener("pointerup", up);
                el.removeEventListener("pointercancel", up);
              };
              el.addEventListener("pointermove", move);
              el.addEventListener("pointerup", up);
              el.addEventListener("pointercancel", up);
            }}
          />
        ))}
    </div>
  );
}
