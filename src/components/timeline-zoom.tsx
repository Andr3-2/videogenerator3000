"use client";

import { Maximize2, Scan, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useStable } from "@/lib/use-stable";
import { Button } from "@/components/ui/button";
import { clampView, wheelView, zoomAround, type View } from "@/lib/timeline-view";
import { cn, formatMs } from "@/lib/utils";

// The same zoom on every timeline (src/lib/timeline-view.ts): Ctrl/⌘ + wheel zooms around the pointer, the wheel
// scrolls along, − / + zoom around the playhead, "Fit" shows the part you're working on, "Whole" all of it, and the
// bar under the timeline shows where the view is (drag it to move along).

const short = (ms: number) => formatMs(ms).replace(/(\.\d)\d*$/, "$1");

/**
 * Wheel over `el`: Ctrl/⌘ (or a pinch) zooms around the pointer, otherwise it scrolls along. A trackpad sends a
 * hundred events a second: they add up and the view changes once per frame. Non-passive, so the page doesn't scroll.
 * `ready`: false while `el` isn't drawn yet (a loading skeleton), so the listener is added once it is.
 */
export function useWheelZoom(
  el: React.RefObject<HTMLElement | null>,
  view: View,
  onView: (v: View) => void,
  lengthMs: number,
  minSpan: number,
  ready = true,
) {
  const latest = useRef({ view, onView });
  useEffect(() => {
    latest.current = { view, onView };
  });
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let pending: View | null = null;
    let raf = 0;
    const onWheel = (e: WheelEvent) => {
      if (lengthMs <= 0) return;
      e.preventDefault();
      const r = node.getBoundingClientRect();
      pending = wheelView(pending ?? latest.current.view, e, (e.clientX - r.left) / Math.max(r.width, 1), r.width, lengthMs, minSpan);
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (pending) latest.current.onView(pending);
          pending = null;
        });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      node.removeEventListener("wheel", onWheel);
    };
  }, [el, lengthMs, minSpan, ready]);
}

/** Zoom in / out (around `aroundMs`, the playhead), Fit (the part you're on), Whole, and how much is shown. */
export function ZoomBar({
  view,
  onView,
  lengthMs,
  minSpan,
  aroundMs,
  fit,
  wholeLabel = "Whole song",
  hint,
  className,
}: {
  view: View;
  onView: (v: View) => void;
  lengthMs: number;
  minSpan: number;
  /** Where − / + zoom around (the playhead); the middle of the view when it's not in it. */
  aroundMs?: number;
  /** "Fit part", "Fit line", "Fit piece": the view for what you're working on. */
  fit?: { label: string; view: View } | null;
  wholeLabel?: string;
  /** More help for this timeline, after the shared one. */
  hint?: React.ReactNode;
  className?: string;
}) {
  const span = view.to - view.from;
  const around = aroundMs !== undefined && aroundMs >= view.from && aroundMs <= view.to ? aroundMs : view.from + span / 2;
  const whole = span >= lengthMs - 1;
  return (
    <div className={cn("flex flex-wrap items-center gap-1 text-xs text-muted-foreground", className)}>
      <Button variant="ghost" size="sm" aria-label="Zoom in" title="Zoom in (Ctrl + wheel)" onClick={() => onView(zoomAround(view, around, 0.5, lengthMs, minSpan))} disabled={span <= Math.min(minSpan, lengthMs) + 1}>
        <ZoomIn aria-hidden />
      </Button>
      <Button variant="ghost" size="sm" aria-label="Zoom out" title="Zoom out (Ctrl + wheel)" onClick={() => onView(zoomAround(view, around, 2, lengthMs, minSpan))} disabled={whole}>
        <ZoomOut aria-hidden />
      </Button>
      {fit && (
        <Button variant="ghost" size="sm" onClick={() => onView(fit.view)}>
          <Scan aria-hidden /> {fit.label}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => onView({ from: 0, to: lengthMs })} disabled={whole}>
        <Maximize2 aria-hidden /> {wholeLabel}
      </Button>
      <span className="ml-auto text-right">
        Showing {short(view.from)}–{short(view.to)} · Ctrl + wheel to zoom, wheel to scroll · drag the red line to move the playhead
        {hint && <> · {hint}</>}
      </span>
    </div>
  );
}

/**
 * The whole song/clip as a thin bar: the marks (the part, the pieces) and the window the timeline shows. Click to look
 * there, drag the window to move along. Hidden while everything is in view.
 */
export function TimelineOverview({
  view,
  onView,
  lengthMs,
  minSpan,
  marks = [],
  playheadMs,
  className,
}: {
  view: View;
  onView: (v: View) => void;
  lengthMs: number;
  minSpan: number;
  marks?: { startMs: number; endMs: number }[];
  playheadMs?: number;
  className?: string;
}) {
  const span = view.to - view.from;
  if (lengthMs <= 0 || span >= lengthMs - 1) return null;
  const pct = (ms: number) => `${(ms / lengthMs) * 100}%`;
  const moveTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onView(clampView(((e.clientX - r.left) / r.width) * lengthMs - span / 2, span, lengthMs, minSpan));
  };
  return (
    <div
      className={cn("relative h-3 cursor-pointer touch-none rounded-full bg-secondary", className)}
      title="The whole thing: drag the window to move along"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        moveTo(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && moveTo(e)}
    >
      {marks.map((m, i) => (
        <div key={i} className="absolute inset-y-0 rounded-full bg-primary/70" style={{ left: pct(m.startMs), width: `max(3px, ${pct(m.endMs - m.startMs)})` }} />
      ))}
      {playheadMs !== undefined && <div className="absolute -inset-y-0.5 w-0.5 bg-destructive" style={{ left: pct(playheadMs) }} aria-hidden />}
      <div className="absolute -inset-y-0.5 rounded-full border-2 border-foreground/50 bg-foreground/5" style={{ left: pct(view.from), width: `max(8px, ${pct(span)})` }} />
    </div>
  );
}

/**
 * Pointer handlers that move the playhead while you press and drag on a timeline (the red line follows the pointer).
 * `msAt` turns the pointer's x into a time; `onSeek` moves the player. `when` can skip presses meant for something
 * else (a word, a piece). Spread the result on the element.
 */
export function useScrub(msAt: (clientX: number, el: HTMLElement) => number, onSeek: (ms: number) => void, when?: (e: React.PointerEvent) => boolean) {
  const at = useStable(msAt);
  const seek = useStable(onSeek);
  const allow = useStable((e: React.PointerEvent) => (when ? when(e) : true));
  return useMemo(
    () => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || !allow(e)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        seek(at(e.clientX, e.currentTarget));
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(at(e.clientX, e.currentTarget));
      },
    }),
    [at, seek, allow],
  );
}
