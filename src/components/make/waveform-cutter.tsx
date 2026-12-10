"use client";

import { Flag, FlagOff, Magnet, Repeat } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { onSpaceKey } from "@/components/player-surface";
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin, { type Region } from "wavesurfer.js/dist/plugins/regions.esm.js";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { MediaControls } from "@/components/media-controls";
import { arrowStep, HANDLE_STYLE, SELECTED_PART_COLOR } from "@/components/range-handle";
import { SectionBar } from "@/components/section-bar";
import { TimelineOverview, useScrub, useWheelZoom, ZoomBar } from "@/components/timeline-zoom";
import { fitView, ticksIn, type View } from "@/lib/timeline-view";
import type { SongSection } from "@/lib/song-sections";
import { cssVar, isDark, subscribeTheme } from "@/lib/theme";
import { onVolumeSaved, savedVolume } from "@/lib/volume";
import { formatMs } from "@/lib/utils";

/** The waveform's colours from the current theme (a canvas can't read CSS variables itself). */
const waveColors = () => ({ waveColor: cssVar("--muted-foreground"), progressColor: cssVar("--foreground"), cursorColor: cssVar("--destructive") });

export type Range = { startMs: number; endMs: number };
export type LineMark = { startMs: number; endMs: number; text: string };

const SNAP_MS = 400; // a handle dropped this close to a line or downbeat jumps onto it
const LINE_PAD_MS = 120; // start a little before the first word, end a little after the last
const MIN_SPAN = 2000; // the closest zoom: 2 s across the waveform

/** The nearest snap point to `ms` within reach, preferring lyric line edges over downbeats. */
export function snap(ms: number, edge: "start" | "end", lines: LineMark[], downbeats: number[]) {
  const linePoints = lines.map((l) => (edge === "start" ? Math.max(l.startMs - LINE_PAD_MS, 0) : l.endMs + LINE_PAD_MS));
  const nearest = (points: number[]) =>
    points.reduce<number | null>((best, p) => (Math.abs(p - ms) <= SNAP_MS && (best === null || Math.abs(p - ms) < Math.abs(best - ms)) ? p : best), null);
  return nearest(linePoints) ?? nearest(downbeats) ?? ms;
}

export function WaveformCutter({
  audioUrl,
  value,
  onChange,
  lines,
  downbeats,
  onMedia,
  sections,
  onSection,
}: {
  audioUrl: string;
  value: Range;
  onChange: (r: Range) => void;
  lines: LineMark[];
  downbeats: number[];
  /** The song's audio element, for what follows it (the karaoke line), and null when it goes away. */
  onMedia?: (media: HTMLMediaElement | null) => void;
  /** The song's sections, as bands over the waveform; clicking one calls onSection (with Shift held: extend). */
  sections?: SongSection[];
  onSection?: (index: number, extend: boolean) => void;
}) {
  // The part of the song the waveform shows, zoomed and scrolled like every timeline (timeline-zoom.tsx); the
  // section bands and the ruler follow it.
  const [lengthMs, setLengthMs] = useState(0);
  const [view, setView] = useState<View>({ from: 0, to: 1 });
  const [nowMs, setNowMs] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const rulerHead = useRef<HTMLSpanElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const ws = useRef<WaveSurfer | null>(null);
  const region = useRef<Region | null>(null);
  const [ready, setReady] = useState(false);
  const media = useRef<HTMLMediaElement | null>(null);
  // The view WaveSurfer shows now (for the ruler's red line, moved outside React), and Space's play / pause.
  const shown = useRef<View>(view);
  const togglePlayRef = useRef(() => {});
  const [loop, setLoop] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false);
  useEffect(() => {
    ws.current?.setOptions(waveColors());
  }, [dark]);
  // Handlers read the latest settings through refs, so the waveform is created only once.
  const opts = useRef({ loop, snapOn, lines, downbeats, onChange, onMedia });
  useEffect(() => {
    opts.current = { loop, snapOn, lines, downbeats, onChange, onMedia };
  });
  // The latest range, so a waveform built again (Next keeps pages mounted and re-runs their effects when you
  // come back) draws the part you're on now, not the one the page first opened with.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  // A focused handle's ← / →: that edge moves (keeping at least 1 s), read through a ref by the listener.
  const onArrow = useRef<(start: boolean, d: number) => void>(() => {});
  useEffect(() => {
    onArrow.current = (start, d) => {
      const { startMs, endMs } = latest.current;
      setPart(
        region.current,
        opts.current.onChange,
        start
          ? { startMs: Math.max(0, Math.min(startMs + d, endMs - 1000)), endMs }
          : { startMs, endMs: Math.min(lengthMs || Infinity, Math.max(endMs + d, startMs + 1000)) },
      );
    };
  });

  useEffect(() => {
    if (!container.current) return;
    setReady(false); // a new instance: not loaded yet (zooming before that throws "No audio loaded")
    const regions = RegionsPlugin.create();
    const w = WaveSurfer.create({
      container: container.current,
      url: audioUrl,
      height: 112,
      ...waveColors(),
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      cursorWidth: 2,
      dragToSeek: true,
      hideScrollbar: true, // the bar under the ruler shows where you are instead
      autoCenter: false,
      // WaveSurfer's own following calls scrollIntoView on every frame, which forces a layout each time (a third of
      // the page's work while playing): moveHead below scrolls only when the playhead leaves the view.
      autoScroll: false,
      plugins: [regions],
    });
    ws.current = w;
    media.current = w.getMediaElement();
    opts.current.onMedia?.(w.getMediaElement());
    // Its audio isn't on the page, so the app-wide volume memory can't reach it: the saved volume is set here.
    const saved = savedVolume();
    if (saved !== null) w.setVolume(saved);
    const stopVolume = onVolumeSaved((v) => w.setVolume(v));
    w.on("ready", () => {
      const r = regions.addRegion({
        start: latest.current.startMs / 1000,
        end: latest.current.endMs / 1000,
        color: SELECTED_PART_COLOR,
        drag: true,
        resize: true,
      });
      region.current = r;
      styleRegion(r, (start, d) => onArrow.current(start, d));
      const ms = w.getDuration() * 1000;
      setLengthMs(ms);
      setView({ from: 0, to: ms });
      setReady(true);
    });
    // WaveSurfer scrolls on its own while playing past the edge: the view follows.
    w.on("scroll", (start, end) => {
      const from = start * 1000;
      const to = end * 1000;
      setView((v) => (Math.abs(v.from - from) > 5 || Math.abs(v.to - to) > 5 ? { from, to } : v));
    });
    const moveHead = (sec: number) => {
      const { from, to } = shown.current;
      const el = rulerHead.current;
      if (!el) return;
      const ms = sec * 1000;
      // Zoomed in and playing past the view: scroll once to bring it back in (the "scroll" event updates the view).
      if (w.isPlaying() && (ms > to || ms < from) && to - from < w.getDuration() * 1000 - 50) w.setScrollTime(Math.max(sec - (to - from) / 10000, 0));
      el.style.display = ms >= from && ms <= to ? "" : "none";
      el.style.left = `${((ms - from) / Math.max(to - from, 1)) * 100}%`;
    };
    w.on("timeupdate", moveHead);
    w.on("seeking", (sec) => setNowMs(sec * 1000));
    w.on("pause", () => setNowMs(w.getCurrentTime() * 1000));
    regions.on("region-updated", (r) => {
      const o = opts.current;
      let start = r.start * 1000;
      let end = r.end * 1000;
      if (o.snapOn) {
        start = snap(start, "start", o.lines, o.downbeats);
        end = snap(end, "end", o.lines, o.downbeats);
        if (end - start < 1000) end = start + 1000;
        r.setOptions({ start: start / 1000, end: end / 1000 });
      }
      o.onChange({ startMs: Math.round(start), endMs: Math.round(end) });
    });
    // Loop the part while you adjust it.
    regions.on("region-out", (r) => {
      if (opts.current.loop && w.isPlaying()) r.play();
    });
    // Playing starts in the part (the player bar's play, from wherever the playhead was).
    w.on("play", () => {
      const r = region.current;
      const t = w.getCurrentTime();
      if (r && (t < r.start - 0.05 || t >= r.end - 0.05)) w.setTime(r.start);
    });
    return () => {
      media.current = null;
      stopVolume();
      setReady(false);
      opts.current.onMedia?.(null);
      w.destroy();
      ws.current = null;
      region.current = null;
    };
  }, [audioUrl]);

  // Keep the region in step when the range changes from outside (a saved part is picked).
  useEffect(() => {
    const r = region.current;
    if (!r) return;
    if (Math.abs(r.start * 1000 - value.startMs) > 5 || Math.abs(r.end * 1000 - value.endMs) > 5) {
      r.setOptions({ start: value.startMs / 1000, end: value.endMs / 1000 });
    }
  }, [value.startMs, value.endMs]);

  // Show the view: as many pixels per second as fit it across, scrolled to its start.
  useEffect(() => {
    const w = ws.current;
    shown.current = view;
    if (!ready || !w) return;
    const width = w.getWidth();
    const span = view.to - view.from;
    if (width <= 0 || span <= 0) return;
    try {
      const pxPerSec = width / (span / 1000);
      if (Math.abs((w.options.minPxPerSec ?? 0) - pxPerSec) > 0.01) w.zoom(pxPerSec);
      if (Math.abs((w.getScroll() / Math.max(pxPerSec, 1)) * 1000 - view.from) > 5) w.setScrollTime(view.from / 1000);
    } catch {
      /* the audio is still loading: the next change zooms */
    }
    if (rulerHead.current) {
      const ms = w.getCurrentTime() * 1000;
      rulerHead.current.style.display = ms >= view.from && ms <= view.to ? "" : "none";
      rulerHead.current.style.left = `${((ms - view.from) / span) * 100}%`;
    }
  }, [view, ready]);
  useWheelZoom(box, view, setView, lengthMs, MIN_SPAN);
  // The ruler under the waveform: press and drag to move the playhead (the red line).
  const scrub = useScrub(
    (clientX, el) => {
      const r = el.getBoundingClientRect();
      return Math.min(Math.max(view.from + ((clientX - r.left) / r.width) * (view.to - view.from), 0), lengthMs);
    },
    (ms) => {
      ws.current?.setTime(ms / 1000);
      setNowMs(ms);
    },
  );

  // Space plays or pauses the part; ← / → jump 5 s (not while typing).
  useEffect(
    () =>
      onSpaceKey(
        () => togglePlayRef.current(),
        (e) => {
          const w = ws.current;
          if (!w || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
          e.preventDefault();
          const t = w.getCurrentTime() + (e.key === "ArrowLeft" ? -5 : 5);
          w.setTime(Math.min(Math.max(t, 0), w.getDuration() || t));
        },
      ),
    [],
  );

  /** "Start here" / "End here": that edge of the part goes to the playhead (keeping at least 1 s). */
  function setEdge(edge: "start" | "end") {
    const ms = Math.round((ws.current?.getCurrentTime() ?? 0) * 1000);
    const set = (next: Range) => setPart(region.current, onChange, next);
    if (edge === "start") set({ startMs: Math.min(ms, Math.max(value.endMs - 1000, 0)), endMs: Math.max(value.endMs, ms + 1000) });
    else set({ startMs: Math.min(value.startMs, Math.max(ms - 1000, 0)), endMs: Math.max(ms, value.startMs + 1000) });
  }

  useEffect(() => {
    togglePlayRef.current = () => {
      const w = ws.current;
      const r = region.current;
      if (!w || !r) return;
      if (w.isPlaying()) w.pause();
      else r.play();
    };
  }, []);


  const span = Math.max(view.to - view.from, 1);
  const { step, ticks } = ticksIn(view);
  const at = (ms: number) => `${((ms - view.from) / span) * 100}%`;
  return (
    <div className="flex flex-col gap-3">
      <div ref={box} className="relative overflow-hidden rounded-lg border bg-card px-2 pt-3 pb-1">
        {sections && sections.length > 0 && ready && (
          <div className="mb-1.5 overflow-hidden">
            <div style={{ width: `${(lengthMs / span) * 100}%`, transform: `translateX(-${(view.from / lengthMs) * 100}%)` }}>
              <SectionBar sections={sections} durationMs={lengthMs} selected={value} onSection={onSection ? (i, e) => onSection(i, e.shiftKey) : undefined} />
            </div>
          </div>
        )}
        <div ref={container} aria-label="Song waveform. Drag the yellow area's edges to choose the part." />
        {/* Ruler: press and drag to move the playhead. */}
        <div className="relative mt-1 h-5 cursor-pointer touch-none overflow-hidden border-t text-[11px] tabular-nums text-muted-foreground select-none" {...scrub}>
          {ready &&
            ticks.map((ms) => (
              <span key={ms} className="pointer-events-none absolute top-0 border-l pl-1" style={{ left: at(ms) }}>
                {step < 1000 ? formatMs(ms).replace(/(\.\d)\d*$/, "$1") : formatMs(ms).split(".")[0]}
              </span>
            ))}
          <span ref={rulerHead} className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-px bg-destructive" style={{ display: "none" }} aria-hidden />
        </div>
        {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Loading the waveform…</p>}
      </div>
      {ready && (
        <>
          <TimelineOverview view={view} onView={setView} lengthMs={lengthMs} minSpan={MIN_SPAN} marks={[value]} playheadMs={nowMs} />
          <ZoomBar
            view={view}
            onView={setView}
            lengthMs={lengthMs}
            minSpan={MIN_SPAN}
            aroundMs={nowMs}
            fit={{ label: "Fit part", view: fitView(value, lengthMs, MIN_SPAN, 10_000) }}
          />
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <MediaControls target={media} range={{ start: value.startMs, end: value.endMs }} volume className="w-full text-sm" />
        <Button variant="outline" size="sm" disabled={!ready} onClick={() => setEdge("start")} title="Start the part where the playhead is">
          <Flag aria-hidden /> Start here
        </Button>
        <Button variant="outline" size="sm" disabled={!ready} onClick={() => setEdge("end")} title="End the part where the playhead is">
          <FlagOff aria-hidden /> End here
        </Button>
        <Toggle pressed={loop} onPressedChange={setLoop} title="Play the part over and over while you adjust it">
          <Repeat aria-hidden /> Loop
        </Toggle>
        <Toggle pressed={snapOn} onPressedChange={setSnapOn} title="Edges snap to lyric lines and downbeats">
          <Magnet aria-hidden /> Snap
        </Toggle>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Start</dt>
          <dd className="tabular-nums">{formatMs(value.startMs)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">End</dt>
          <dd className="tabular-nums">{formatMs(value.endMs)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-muted-foreground">Video length</dt>
          <dd className="font-semibold tabular-nums">{formatMs(value.endMs - value.startMs)}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * The part in the main colour with the app's handles (range-handle.tsx): WaveSurfer draws it in its own shadow DOM,
 * so it's styled from here. Each handle takes the keyboard: ← / → move it 100 ms, Shift 1 s (`onArrow`).
 */
function styleRegion(r: Region, onArrow: (start: boolean, d: number) => void) {
  const el = r.element;
  if (!el) return;
  el.style.boxShadow = "inset 0 0 0 2px var(--primary)";
  el.querySelectorAll<HTMLElement>('[part~="region-handle"]').forEach((h) => {
    const start = h.getAttribute("part")?.includes("left") ?? false;
    Object.assign(h.style, HANDLE_STYLE, start ? { left: "-6px" } : { right: "-6px" });
    h.tabIndex = 0;
    h.setAttribute("role", "slider");
    h.setAttribute("aria-label", start ? "Start of the part" : "End of the part");
    h.addEventListener("focus", () => (h.style.outline = "2px solid var(--ring)"));
    h.addEventListener("blur", () => (h.style.outline = "none"));
    h.addEventListener("keydown", (e) => {
      const d = arrowStep(e);
      if (d !== null) onArrow(start, d);
    });
  });
}

/** A new part from the keyboard or the buttons (drags come through WaveSurfer's own events). */
function setPart(region: Region | null, onChange: (r: Range) => void, next: Range) {
  region?.setOptions({ start: next.startMs / 1000, end: next.endMs / 1000 });
  onChange(next);
}
