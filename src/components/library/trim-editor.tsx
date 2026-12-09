"use client";

import { Flag, FlagOff, Maximize2, Pause, Play, Scan, ZoomIn, ZoomOut } from "lucide-react";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CLIP_MAX_MS, CLIP_MIN_MS } from "@/lib/clip-framing";
import { cn, formatMs } from "@/lib/utils";

export type Trim = { start: number; end: number };
type View = { from: number; to: number };

const t = (ms: number) => formatMs(ms).replace(/(\.\d)\d*$/, "$1"); // 0:12.4
const MIN_SPAN = 2000; // most zoomed in: 2 s across the timeline

/** A view of the timeline around the part: the part takes about a third of it (at least 20 s shown). */
function fitView(v: Trim, lengthMs: number): View {
  const span = Math.min(Math.max((v.end - v.start) * 3, 20_000), lengthMs);
  return clampView((v.start + v.end) / 2 - span / 2, span, lengthMs);
}
function clampView(from: number, span: number, lengthMs: number): View {
  const s = Math.min(Math.max(span, Math.min(MIN_SPAN, lengthMs)), lengthMs);
  const f = Math.min(Math.max(from, 0), lengthMs - s);
  return { from: f, to: f + s };
}
/** Tick spacing that gives about 6 labels across the view. */
function tickStep(span: number) {
  const steps = [250, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000];
  return steps.find((s) => span / s <= 7) ?? 600_000;
}

/**
 * Choose the part of the clip's original it uses. The timeline is zoomed in around the part: − / + or Ctrl + wheel
 * zoom (around the pointer), the wheel scrolls along, and the bar under it shows the whole video and the window you're
 * looking at (drag it to move). Drag the two handles, or focus one and use ← / → (Shift for 1 s), or play and press
 * "Start here" / "End here". The part loops while playing. Between 0.5 and 60 seconds.
 */
export function TrimEditor({ clipId, lengthMs, value, onChange }: { clipId: string; lengthMs: number; value: Trim; onChange: (v: Trim) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(video);
  const track = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(value.start);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState<View>(() => fitView(value, lengthMs));
  const latest = useRef({ value, view });
  useEffect(() => {
    latest.current = { value, view };
  });

  // Loop the part while playing, and move the playhead.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      const ms = v.currentTime * 1000;
      const { start, end } = latest.current.value;
      if (ms >= end || ms < start - 250) v.currentTime = start / 1000;
      setNow(v.currentTime * 1000);
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPlaying(true);
      raf = requestAnimationFrame(tick);
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(raf);
    };
    const onSeeked = () => setNow(v.currentTime * 1000);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("seeked", onSeeked);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("seeked", onSeeked);
    };
  }, []);

  // Wheel over the timeline: Ctrl/⌘ (or a pinch) zooms around the pointer, otherwise it scrolls along.
  // A non-passive listener, so the page and the dialog don't scroll instead.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view: v } = latest.current;
      const span = v.to - v.from;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const at = v.from + ((e.clientX - r.left) / r.width) * span;
        const next = span * Math.pow(1.0015, e.deltaY);
        setView(clampView(at - (at - v.from) * (next / span), next, lengthMs));
      } else {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        setView(clampView(v.from + (d / r.width) * span, span, lengthMs));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [lengthMs]);

  /** Apply a new start or end, keeping 0.5–60 s: the other end follows when needed. */
  function set(edge: "start" | "end", ms: number) {
    const { start: s0, end: e0 } = latest.current.value;
    const x = Math.round(Math.min(Math.max(ms, 0), lengthMs));
    let start = s0;
    let end = e0;
    if (edge === "start") {
      start = Math.min(x, lengthMs - CLIP_MIN_MS);
      if (end - start < CLIP_MIN_MS) end = start + CLIP_MIN_MS;
      if (end - start > CLIP_MAX_MS) end = start + CLIP_MAX_MS;
    } else {
      end = Math.max(x, CLIP_MIN_MS);
      if (end - start < CLIP_MIN_MS) start = end - CLIP_MIN_MS;
      if (end - start > CLIP_MAX_MS) start = end - CLIP_MAX_MS;
    }
    onChange({ start, end });
    const el = video.current;
    if (el) el.currentTime = (edge === "start" ? start : Math.max(end - 1000, start)) / 1000;
  }

  const span = view.to - view.from;
  const x = (ms: number) => `${((ms - view.from) / span) * 100}%`;
  const zoomBy = (k: number) => {
    const mid = now >= view.from && now <= view.to ? now : (value.start + value.end) / 2;
    const next = span * k;
    setView(clampView(mid - (mid - view.from) * (next / span), next, lengthMs));
  };
  const step = tickStep(span);
  const ticks: number[] = [];
  for (let ms = Math.ceil(view.from / step) * step; ms <= view.to; ms += step) ticks.push(ms);
  const length = value.end - value.start;
  const whole = span >= lengthMs - 1;

  return (
    <div className="flex flex-col gap-3">
      <video
        ref={video}
        // A fixed address: putting the start in it (#t=) made the video reload, and flicker, every time the start moved.
        src={`/api/clips/${clipId}/original`}
        onLoadedMetadata={(e) => (e.currentTarget.currentTime = latest.current.value.start / 1000)}
        muted
        playsInline
        preload="metadata"
        className="max-h-56 w-full rounded-md border bg-black object-contain"
        onClick={(e) => (e.currentTarget.paused ? e.currentTarget.play() : e.currentTarget.pause())}
      />

      {/* Zoomed timeline: click to look there; the kept part is highlighted. */}
      <div className="flex flex-col gap-1">
        <div
          ref={track}
          className="relative h-12 cursor-pointer touch-none select-none overflow-hidden rounded-md bg-secondary"
          onPointerDown={(e) => {
            const el = video.current;
            const r = e.currentTarget.getBoundingClientRect();
            if (el) el.currentTime = Math.min(Math.max(view.from + ((e.clientX - r.left) / r.width) * span, 0), lengthMs) / 1000;
          }}
        >
          {ticks.map((ms) => (
            <div key={ms} className="pointer-events-none absolute inset-y-0 border-l border-foreground/10" style={{ left: x(ms) }} aria-hidden />
          ))}
          <div
            className="absolute inset-y-0 bg-primary/15 ring-2 ring-primary ring-inset"
            style={{ left: x(value.start), width: `${(length / span) * 100}%` }}
          />
          {now >= view.from && now <= view.to && (
            <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-destructive" style={{ left: x(now) }} aria-hidden />
          )}
          <Handle label="Start" at={value.start} view={view} lengthMs={lengthMs} track={track} onSet={(ms) => set("start", ms)} />
          <Handle label="End" at={value.end} view={view} lengthMs={lengthMs} track={track} onSet={(ms) => set("end", ms)} />
        </div>
        <div className="relative h-4 text-[11px] tabular-nums text-muted-foreground" aria-hidden>
          {ticks.map((ms) => (
            <span key={ms} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: x(ms) }}>
              {step < 1000 ? t(ms) : formatMs(ms).split(".")[0]}
            </span>
          ))}
        </div>

        {/* The whole video: where the part is, and the window shown above (drag it, or click to jump). */}
        <div
          ref={overview}
          className="relative mt-1 h-3 cursor-pointer touch-none rounded-full bg-secondary"
          title="The whole video: drag the window to move along"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = e.currentTarget.getBoundingClientRect();
            setView(clampView(((e.clientX - r.left) / r.width) * lengthMs - span / 2, span, lengthMs));
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const r = e.currentTarget.getBoundingClientRect();
            setView(clampView(((e.clientX - r.left) / r.width) * lengthMs - span / 2, span, lengthMs));
          }}
        >
          <div
            className="absolute inset-y-0 rounded-full bg-primary"
            style={{ left: `${(value.start / lengthMs) * 100}%`, width: `max(3px, ${(length / lengthMs) * 100}%)` }}
          />
          <div
            className="absolute -inset-y-0.5 rounded-full border-2 border-foreground/50 bg-foreground/5"
            style={{ left: `${(view.from / lengthMs) * 100}%`, width: `max(8px, ${(span / lengthMs) * 100}%)` }}
          />
        </div>
        <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
          <span>0:00</span>
          <span>{t(lengthMs)}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => (video.current?.paused ? video.current.play() : video.current?.pause())}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />} {playing ? "Pause" : "Play the part"}
        </Button>
        <Button variant="outline" size="sm" onClick={() => set("start", now)}>
          <Flag aria-hidden /> Start here
        </Button>
        <Button variant="outline" size="sm" onClick={() => set("end", now)}>
          <FlagOff aria-hidden /> End here
        </Button>
        <span className={cn("ml-auto text-sm tabular-nums", length >= CLIP_MAX_MS && "text-amber-900")}>
          {t(value.start)} – {t(value.end)} · <strong>{t(length)}</strong>
          {length >= CLIP_MAX_MS && " (the most a clip can be)"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <Button variant="ghost" size="sm" onClick={() => zoomBy(0.5)} disabled={span <= MIN_SPAN} aria-label="Zoom in">
          <ZoomIn aria-hidden />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => zoomBy(2)} disabled={whole} aria-label="Zoom out">
          <ZoomOut aria-hidden />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setView(fitView(value, lengthMs))}>
          <Scan aria-hidden /> Fit part
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setView({ from: 0, to: lengthMs })} disabled={whole}>
          <Maximize2 aria-hidden /> Whole video
        </Button>
        <span className="ml-auto">Showing {t(span)} · Ctrl + wheel to zoom, wheel to scroll</span>
      </div>
    </div>
  );
}

/** A start or end handle on the zoomed timeline: drag it, or focus it and use ← / → (Shift: 1 s). Off-view handles hide. */
function Handle({
  label,
  at,
  view,
  lengthMs,
  track,
  onSet,
}: {
  label: string;
  at: number;
  view: View;
  lengthMs: number;
  track: React.RefObject<HTMLDivElement | null>;
  onSet: (ms: number) => void;
}) {
  const span = view.to - view.from;
  const inView = at >= view.from && at <= view.to;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(lengthMs / 1000)}
      aria-valuenow={Math.round(at / 1000)}
      aria-valuetext={t(at)}
      className={cn(
        "absolute top-1/2 z-10 h-10 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none rounded-sm border-2 border-background bg-foreground shadow outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !inView && "opacity-0",
      )}
      style={{ left: `${((Math.min(Math.max(at, view.from), view.to) - view.from) / span) * 100}%` }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const el = track.current;
        if (!el || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const r = el.getBoundingClientRect();
        onSet(view.from + ((e.clientX - r.left) / r.width) * span);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation(); // not the dialog's previous / next clip
        onSet(at + (e.shiftKey ? 1000 : 100) * (e.key === "ArrowLeft" ? -1 : 1));
      }}
    />
  );
}
