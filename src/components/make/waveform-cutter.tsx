"use client";

import { Magnet, Pause, Play, Repeat, ZoomIn } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { onSpaceKey } from "@/components/player-surface";
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin, { type Region } from "wavesurfer.js/dist/plugins/regions.esm.js";
import { Button } from "@/components/ui/button";
import { cssVar, isDark, subscribeTheme } from "@/lib/theme";
import { cn, formatMs } from "@/lib/utils";

/** The waveform's colours from the current theme (a canvas can't read CSS variables itself). */
const waveColors = () => ({ waveColor: cssVar("--muted-foreground"), progressColor: cssVar("--foreground"), cursorColor: cssVar("--foreground") });

export type Range = { startMs: number; endMs: number };
export type LineMark = { startMs: number; endMs: number; text: string };

const SNAP_MS = 400; // a handle dropped this close to a line or downbeat jumps onto it
const LINE_PAD_MS = 120; // start a little before the first word, end a little after the last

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
}: {
  audioUrl: string;
  value: Range;
  onChange: (r: Range) => void;
  lines: LineMark[];
  downbeats: number[];
}) {
  const container = useRef<HTMLDivElement>(null);
  const ws = useRef<WaveSurfer | null>(null);
  const region = useRef<Region | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const [zoom, setZoom] = useState(0);
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false);
  useEffect(() => {
    ws.current?.setOptions(waveColors());
  }, [dark]);
  // Handlers read the latest settings through refs, so the waveform is created only once.
  const opts = useRef({ loop, snapOn, lines, downbeats, onChange });
  useEffect(() => {
    opts.current = { loop, snapOn, lines, downbeats, onChange };
  });
  // The latest range, so a waveform built again (Next keeps pages mounted and re-runs their effects when you
  // come back) draws the part you're on now, not the one the page first opened with.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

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
      dragToSeek: true,
      plugins: [regions],
    });
    ws.current = w;
    w.on("ready", () => {
      const r = regions.addRegion({
        start: latest.current.startMs / 1000,
        end: latest.current.endMs / 1000,
        color: "rgba(250, 204, 21, 0.25)",
        drag: true,
        resize: true,
      });
      region.current = r;
      setReady(true);
    });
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
    w.on("play", () => setPlaying(true));
    w.on("pause", () => setPlaying(false));
    return () => {
      setReady(false);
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

  useEffect(() => {
    if (!ready) return;
    try {
      ws.current?.zoom(zoom);
    } catch {
      /* the audio is still loading: the next change zooms */
    }
  }, [zoom, ready]);

  // Space plays or pauses the part; ← / → jump 5 s (not while typing).
  useEffect(
    () =>
      onSpaceKey(
        () => togglePlayRef.current(),
        (e) => {
          const w = ws.current;
          if (!w || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
          if ((e.target as HTMLInputElement | null)?.type === "range") return; // the zoom slider uses arrows
          e.preventDefault();
          const t = w.getCurrentTime() + (e.key === "ArrowLeft" ? -5 : 5);
          w.setTime(Math.min(Math.max(t, 0), w.getDuration() || t));
        },
      ),
    [],
  );
  const togglePlayRef = useRef(() => {});
  useEffect(() => {
    togglePlayRef.current = togglePlay;
  });

  function togglePlay() {
    const w = ws.current;
    const r = region.current;
    if (!w || !r) return;
    if (w.isPlaying()) w.pause();
    else r.play();
  }

  const inPart = lines.filter((l) => l.startMs >= value.startMs - 50 && l.startMs < value.endMs);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-lg border bg-card px-2 py-3">
        <div ref={container} aria-label="Song waveform. Drag the yellow area's edges to choose the part." />
        {!ready && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Loading the waveform…</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button onClick={togglePlay} disabled={!ready} aria-label={playing ? "Pause" : "Play the part"}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />} {playing ? "Pause" : "Play part"}
        </Button>
        <ToggleChip on={loop} onClick={() => setLoop(!loop)} icon={<Repeat className="size-4" aria-hidden />} label="Loop" />
        <ToggleChip on={snapOn} onClick={() => setSnapOn(!snapOn)} icon={<Magnet className="size-4" aria-hidden />} label="Snap to lines and beats" />
        <label className="ml-auto flex items-center gap-2 text-muted-foreground">
          <ZoomIn className="size-4" aria-hidden />
          <span className="sr-only">Zoom</span>
          <input type="range" min={0} max={120} step={10} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-28 accent-primary" />
        </label>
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
      <div className="rounded-md bg-secondary/60 px-3 py-2 text-sm">
        {inPart.length ? (
          <>
            <span className="text-muted-foreground">Lyrics in this part: </span>
            {inPart.map((l) => l.text).join(" / ")}
          </>
        ) : (
          <span className="text-muted-foreground">No sung lines in this part: the video will have no captions.</span>
        )}
      </div>
    </div>
  );
}

function ToggleChip({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-sm",
        on ? "border-primary bg-primary/5 font-medium" : "text-muted-foreground hover:bg-secondary",
      )}
    >
      {icon} {label}
    </button>
  );
}
