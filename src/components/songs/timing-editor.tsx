"use client";

import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  ChevronRight,
  Hand,
  MapPin,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Segmented } from "@/components/captions/controls";
import { isTypingTarget } from "@/components/shell/events";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { cssVar } from "@/lib/theme";
import {
  type DragMode,
  dragWord,
  endTap,
  lineDrag,
  linePositions,
  placeLine as placeLineAt,
  shiftLines,
  snapLine as snapLineTo,
  tapLastEnd,
  tapTime,
  tapWord,
  type TimedWord,
} from "@/lib/timing-ops";
import { useMediaFrames, useSongPeaks } from "@/lib/use-media-frames";
import { useStable } from "@/lib/use-stable";
import { cn, formatMs } from "@/lib/utils";

// The timing editor on the song page (.claude/docs/build-status.md, "Timing editor").
// - Words the analyzer guessed (it couldn't hear them, so it spread them evenly over a gap) are marked; "Next to
//   check" goes from one to the next.
// - Tap along: play the line (slower if you like) and tap Space as each word starts; one more tap ends the last word.
// - Drag a word's block to move it, its edges to change its start or end; Shift-drag moves the rest of the line too.
//   Arrow keys nudge the selected word (10 ms, Shift 100 ms).
// - Re-align this line: the analyzer re-times the line within the stretch shown on the timeline.
// Nothing is saved until Save; Undo (or Ctrl+Z) steps back.
// The edits themselves are pure functions in src/lib/timing-ops.ts; this file holds the view, playhead, focus and wiring.

export type { TimedWord };
type Realign = { lineIndex: number; status: "queued" | "running" | "done" | "failed"; error?: string } | null;
type View = { from: number; to: number };

/** The closest zoom: 0.4 s across the timeline, so even a 40 ms word is wide enough to grab its edges. */
const MIN_SPAN = 400;
const UNDO_STEPS = 50;

/**
 * The line being fixed, per song, kept for the browser tab: the editor starts fresh after Save or a re-align (and
 * after a reload), but stays on that line. sessionStorage can be unavailable (private mode, blocked storage): then
 * it's simply not remembered.
 */
const lastLineKey = (songId: string) => `vg3000:timing-line:${songId}`;
function rememberedLine(songId: string): number | undefined {
  try {
    const v = sessionStorage.getItem(lastLineKey(songId));
    return v === null ? undefined : Number(v);
  } catch {
    return undefined;
  }
}
function rememberLine(songId: string, line: number) {
  try {
    sessionStorage.setItem(lastLineKey(songId), String(line));
  } catch {
    // Not remembered; nothing else depends on it.
  }
}

/** Seek or set the speed of the page's player (helpers, so the editor never writes to a value it was given). */
const seek = (el: HTMLMediaElement, ms: number) => {
  el.currentTime = Math.max(ms, 0) / 1000;
};
const setSpeed = (el: HTMLMediaElement, rate: number) => {
  el.playbackRate = rate;
};

const t = (ms: number) => formatMs(Math.max(ms, 0)).replace(/(\.\d)\d*$/, "$1");
/** To the hundredth of a second (m:ss.cc), for short words. */
const exact = (ms: number) => `${Math.floor(ms / 60_000)}:${((Math.max(ms, 0) % 60_000) / 1000).toFixed(2).padStart(5, "0")}`;

function tickStep(span: number) {
  return [100, 250, 500, 1000, 2000, 5000, 10_000, 30_000, 60_000].find((s) => span / s <= 8) ?? 60_000;
}

/** A view around a line's words: the line plus 1.5 s either side. */
function lineView(words: TimedWord[], length: number): View {
  if (!words.length) return { from: 0, to: Math.min(10_000, length) };
  const from = Math.max(words[0].startMs - 1500, 0);
  const to = Math.min(words[words.length - 1].endMs + 1500, length);
  return { from, to: Math.max(to, from + MIN_SPAN) };
}

function clampView(from: number, span: number, length: number): View {
  const s = Math.min(Math.max(span, MIN_SPAN), length);
  const f = Math.min(Math.max(from, 0), length - s);
  return { from: f, to: f + s };
}

export function TimingEditor({
  songId,
  words,
  lengthMs,
  audio,
  realign,
  onChanged,
}: {
  songId: string;
  words: TimedWord[];
  lengthMs: number;
  audio: React.RefObject<HTMLAudioElement | null>;
  realign: Realign;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<TimedWord[]>(words);
  const [checked, setChecked] = useState<number[]>([]);
  const [history, setHistory] = useState<{ draft: TimedWord[]; checked: number[] }[]>([]);
  const [line, setLine] = useState(() => {
    const remembered = rememberedLine(songId);
    return remembered !== undefined && words.some((w) => w.lineIndex === remembered)
      ? remembered
      : (words.find((w) => w.guessed)?.lineIndex ?? words[0]?.lineIndex ?? 0);
  });
  const [view, setView] = useState<View>(() =>
    lineView(
      words.filter((w) => w.lineIndex === line),
      lengthMs,
    ),
  );
  const [rate, setRate] = useState<"1" | "0.75" | "0.5">("1");
  // When a line moves, the lines after it move by the same amount (for a song that's off by the same amount from some
  // point on). Off: only this line moves, pushing any line it runs into.
  const [follow, setFollow] = useState(false);
  // Whether the song plays (for the Play/Pause button): set when it changes, not every frame. The playhead and the
  // word being sung follow the audio on their own (Playhead, SungLine), so the editor isn't redrawn 60 times a second.
  const [playing, setPlaying] = useState(false);
  const playingNow = useRef(false);
  const [tap, setTap] = useState<{ next: number; snapshot: TimedWord[] } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const peaks = useSongPeaks(songId, "vocals");
  const track = useRef<HTMLDivElement>(null);
  // The selected line's bar: focused when a line is picked in the list, so it takes the keyboard (←/→, Shift, Ctrl).
  const lineBar = useRef<LineBarHandle>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stopAt = useRef<number | null>(null);
  const latest = useRef({ draft, tap, line, view, follow, rate });
  useEffect(() => {
    latest.current = { draft, tap, line, view, follow, rate };
  });

  const lines = useMemo(() => [...new Set(draft.map((w) => w.lineIndex))].sort((a, b) => a - b), [draft]);
  const idx = draft.map((w, i) => ({ w, i })).filter((x) => x.w.lineIndex === line);
  const lineWords = idx.map((x) => x.w);
  const guessCount = draft.filter((w) => w.guessed).length;
  const changed = draft.filter((w, i) => w.startMs !== words[i]?.startMs || w.endMs !== words[i]?.endMs);
  const dirty = changed.length > 0 || checked.length > 0;
  const span = view.to - view.from;
  const busyRealign = realign && (realign.status === "queued" || realign.status === "running");

  /** Record the state for Undo (the last 50 steps are kept); `d` when it's newer than this render's draft. */
  function pushUndo(d = draft) {
    setHistory((h) => [...h.slice(-(UNDO_STEPS - 1)), { draft: d, checked }]);
  }
  /** Record the current state for Undo, then apply a change. */
  function commit(next: TimedWord[], nextChecked = checked) {
    pushUndo();
    setDraft(next);
    setChecked(nextChecked);
  }
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setDraft(last.draft);
    setChecked(last.checked);
  }

  function selectLine(l: number, focusBar = false) {
    rememberLine(songId, l);
    if (focusBar) lineBar.current?.focus();
    setLine(l);
    setSelected(null);
    setView(
      lineView(
        draft.filter((w) => w.lineIndex === l),
        lengthMs,
      ),
    );
  }

  // Playing or not, stopping at the end of "Play line", and keeping the playhead in view while playing. Runs every
  // frame while playing but only sets state when something changes.
  useMediaFrames(audio, (ms, isPlaying) => {
    if (playingNow.current !== isPlaying) {
      playingNow.current = isPlaying;
      setPlaying(isPlaying);
    }
    if (stopAt.current !== null && ms >= stopAt.current) {
      audio.current?.pause();
      stopAt.current = null;
    }
    const v = latest.current.view;
    if (isPlaying && (ms < v.from || ms > v.to)) {
      const s = v.to - v.from;
      const next = clampView(ms - s * 0.2, s, lengthMs);
      latest.current.view = next; // so the next frames don't ask again before the redraw
      setView(next);
    }
  });
  useEffect(() => {
    const el = audio.current;
    return () => {
      if (el) setSpeed(el, 1);
    };
  }, [audio]);
  useEffect(() => {
    if (audio.current) setSpeed(audio.current, Number(rate));
  }, [rate, audio]);

  // Draw the vocals' waveform for the view. The canvas is resized only when its size changes (resizing clears it
  // and makes a new bitmap).
  useEffect(() => {
    const c = canvas.current;
    if (!c || !peaks || peaks === "missing") return;
    const w = Math.round(c.clientWidth * devicePixelRatio);
    const h = Math.round(c.clientHeight * devicePixelRatio);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = cssVar("--muted-foreground");
    const bucketMs = 1000 / peaks.perSecond;
    const per = span / bucketMs / w; // buckets per pixel
    const first = view.from / bucketMs;
    const data = peaks.peaks;
    for (let x = 0; x < w; x++) {
      const a = Math.floor(first + x * per);
      const b = Math.max(a + 1, Math.floor(first + (x + 1) * per));
      let m = 0;
      for (let k = a; k < b && k < data.length; k++) if (data[k] > m) m = data[k];
      const bar = Math.max(1, m * h * 0.95);
      g.fillRect(x, (h - bar) / 2, 1, bar);
    }
  }, [peaks, view, span]);

  // Wheel on the timeline: Ctrl/⌘ zooms around the pointer, otherwise scrolls along. A trackpad sends a hundred
  // events a second: they add up here and the view changes once per frame.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let pending: View | null = null;
    let raf = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = pending ?? latest.current.view;
      const s = v.to - v.from;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const at = v.from + ((e.clientX - r.left) / r.width) * s;
        const next = s * Math.pow(1.0015, e.deltaY);
        pending = clampView(at - (at - v.from) * (next / s), next, lengthMs);
      } else {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        pending = clampView(v.from + (d / r.width) * s, s, lengthMs);
      }
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (pending) setView(pending);
          pending = null;
        });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("wheel", onWheel);
    };
  }, [lengthMs]);

  function playLine() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) return el.pause();
    const first = lineWords[0];
    const last = lineWords[lineWords.length - 1];
    if (!first) return;
    seek(el, first.startMs - 700);
    stopAt.current = last.endMs + 700;
    el.play().catch(() => undefined);
  }

  // ---------- Tap along ----------
  function startTap() {
    const el = audio.current;
    if (!el || !lineWords.length) return;
    setTap({ next: 0, snapshot: draft });
    pushUndo();
    stopAt.current = null;
    seek(el, view.from);
    el.play().catch(() => undefined);
  }
  function tapNow() {
    const el = audio.current;
    const { tap: tp, draft: d, line: l } = latest.current;
    if (!el || !tp) return;
    const at = tapTime(el.currentTime * 1000, el.playbackRate);
    if (tp.next < linePositions(d, l).length) {
      setDraft(tapWord(d, l, tp.next, at));
      setTap({ ...tp, next: tp.next + 1 });
    } else {
      // The extra tap: where the last word ends.
      finishTap(tapLastEnd(d, l, at));
    }
  }
  /** Stop tapping (see endTap in timing-ops). */
  function finishTap(d = latest.current.draft) {
    audio.current?.pause();
    setDraft(endTap(d, latest.current.line, lengthMs));
    setTap(null);
  }
  function cancelTap() {
    const { tap: tp } = latest.current;
    audio.current?.pause();
    if (tp) setDraft(tp.snapshot);
    setTap(null);
  }

  // Keys: tapping (Space taps, Enter finishes, Esc cancels) wins over the page's play / pause; Ctrl+Z undoes.
  // Listened to once; the handler always runs the latest code.
  const onKey = useStable((e: KeyboardEvent) => {
    const { tap: tp } = latest.current;
    if (tp) {
      if (e.code === "Space" || e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code === "Space" && !e.repeat) tapNow();
        if (e.key === "Enter") finishTap();
        if (e.key === "Escape") cancelTap();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !isTypingTarget(e.target)) {
      e.preventDefault();
      undo();
    }
    if (e.key.toLowerCase() === "l" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !isTypingTarget(e.target)) {
      e.preventDefault();
      placeLine();
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onKey]);

  // ---------- Callbacks for the line list and word blocks: one identity each, so those aren't redrawn needlessly ----------
  // The track's width, measured once when a drag starts (not on every pointer move).
  const dragWidth = useRef(1);
  const startDrag = useStable(() => {
    dragWidth.current = track.current?.getBoundingClientRect().width || 1;
    pushUndo();
    return draft;
  });
  const pickLine = useStable((l: number) => selectLine(l, true));
  const selectWord = useStable((i: number) => {
    setSelected(i);
    const l = draft[i]?.lineIndex;
    if (l !== undefined && l !== line) {
      rememberLine(songId, l);
      setLine(l);
    }
  });
  const dragWordAt = useStable((i: number, base: TimedWord[], mode: DragMode, dx: number, ripple: boolean) => {
    setDraft(dragWord(base, i, mode, (dx / dragWidth.current) * span, ripple, lengthMs));
  });
  // Arrows move a word; its start or end (buttons, Ctrl / Alt + arrows) push into a neighbour packed against it.
  const nudgeWord = useStable((i: number, mode: DragMode, dms: number) => commit(dragWord(draft, i, mode, dms, mode !== "move", lengthMs)));
  /** Zoom in on a word (double-click it, or "Zoom to word"): too short to grab otherwise. */
  const zoomToWord = useStable((i: number) => {
    const w = draft[i];
    if (!w) return;
    const s = Math.max(MIN_SPAN, (w.endMs - w.startMs) * 4);
    setView(clampView((w.startMs + w.endMs) / 2 - s / 2, s, lengthMs));
  });
  const lineRows = useMemo(() => lines.map((l) => ({ l, words: draft.filter((w) => w.lineIndex === l) })), [lines, draft]);

  // ---------- Placing and snapping lines ----------
  /** Move the selected line next to a neighbour: right after the previous line (-1) or right before the next one (1). */
  function snapLine(side: -1 | 1) {
    const next = snapLineTo(draft, line, side, follow, lengthMs);
    if (next) commit(next);
  }

  /**
   * Place the selected line so it starts at the playhead (key L): play the song and press L as each line starts; the
   * next line is then selected, so a whole song can be placed in one listen. Taken a little earlier for reaction time.
   */
  function placeLine() {
    const el = audio.current;
    const { draft: d, line: l, follow: f } = latest.current;
    if (!el) return;
    const placed = placeLineAt(d, l, tapTime(el.currentTime * 1000, el.playbackRate), f, lengthMs);
    if (!placed) return;
    pushUndo(d);
    setDraft(placed.words);
    if (placed.nextLine !== undefined) {
      rememberLine(songId, placed.nextLine);
      setLine(placed.nextLine);
      setSelected(null);
    }
  }

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/songs/${songId}/timing`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        words: changed.map((w) => ({ lineIndex: w.lineIndex, wordIndex: w.wordIndex, startMs: w.startMs, endMs: w.endMs })),
        checkedLines: checked,
      }),
    });
    setSaving(false);
    if (!res.ok) return toast({ title: "Couldn't save the timing", description: (await res.json().catch(() => null))?.error, variant: "error" });
    toast({ title: "Timing saved", description: "Videos rendered from now on use it." });
    onChanged();
  }

  async function realignLine() {
    const res = await fetch(`/api/songs/${songId}/timing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineIndex: line, startMs: Math.round(view.from), endMs: Math.round(view.to) }),
    });
    if (!res.ok) return toast({ title: "Couldn't re-align", description: (await res.json().catch(() => null))?.error, variant: "error" });
    toast({ title: "Re-aligning the line", description: "The analyzer is listening to the stretch shown; this takes a few seconds.", variant: "info" });
    onChanged();
  }

  function nextToCheck() {
    const after = lines.filter((l) => l > line).concat(lines.filter((l) => l <= line));
    const l = after.find((x) => draft.some((w) => w.lineIndex === x && w.guessed));
    if (l !== undefined) selectLine(l);
  }

  function markChecked() {
    commit(
      draft.map((w) => (w.lineIndex === line ? { ...w, guessed: false } : w)),
      [...new Set([...checked, line])],
    );
  }

  const ticks: number[] = [];
  const step = tickStep(span);
  for (let ms = Math.ceil(view.from / step) * step; ms <= view.to; ms += step) ticks.push(ms);
  const x = (ms: number) => `${((ms - view.from) / span) * 100}%`;
  const visible = draft.map((w, i) => ({ w, i })).filter(({ w }) => w.endMs >= view.from && w.startMs <= view.to);
  const tapTarget = tap ? lineWords[tap.next] : null;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>Timing</CardTitle>
          {guessCount > 0 ? (
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
              {guessCount} word{guessCount === 1 ? "" : "s"} to check
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
              <Check className="size-3.5" aria-hidden /> Every word checked
            </span>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {guessCount > 0 && (
              <Button variant="outline" size="sm" onClick={nextToCheck} disabled={!!tap}>
                Next to check <ChevronRight aria-hidden />
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={undo} disabled={!history.length || !!tap} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)">
              <Undo2 aria-hidden />
            </Button>
            {dirty && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  commit(
                    words.map((w) => ({ ...w })),
                    [],
                  )
                }
                disabled={!!tap || saving}
                title="Go back to the saved timing"
              >
                <RotateCcw aria-hidden /> Discard
              </Button>
            )}
            <Button size="sm" onClick={save} disabled={!dirty || saving || !!tap}>
              <Save aria-hidden /> {saving ? "Saving…" : "Save timing"}
            </Button>
          </div>
        </div>
        <CardDescription>
          Highlighted words are ones the analyzer couldn&apos;t hear, so it guessed their times. Fix a line with Tap along, by dragging its words, or with
          Re-align; then save. Videos already made keep their captions.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        {/* Lines */}
        <LineList rows={lineRows} line={line} checked={checked} disabled={!!tap} onPick={pickLine} />

        {/* The selected line */}
        <div className="flex min-w-0 flex-col gap-3">
          <SungLine words={lineWords} tapNext={tap ? tap.next : null} audio={audio} />

          {tap && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-primary bg-secondary/50 px-3 py-2 text-sm" role="status">
              <Hand className="size-4 shrink-0" aria-hidden />
              {tapTarget ? (
                <span>
                  Tap <kbd className="rounded border bg-background px-1.5 text-xs">Space</kbd> as <strong>&ldquo;{tapTarget.text}&rdquo;</strong> starts (
                  {tap.next + 1} of {lineWords.length})
                </span>
              ) : (
                <span>
                  One more tap where <strong>&ldquo;{lineWords[lineWords.length - 1]?.text}&rdquo;</strong> ends, or{" "}
                  <kbd className="rounded border bg-background px-1.5 text-xs">Enter</kbd> to keep its length
                </span>
              )}
              <span className="ml-auto text-xs text-muted-foreground">
                <kbd className="rounded border bg-background px-1 text-[11px]">Enter</kbd> done ·{" "}
                <kbd className="rounded border bg-background px-1 text-[11px]">Esc</kbd> cancel
              </span>
            </div>
          )}

          {/* Waveform and word blocks */}
          <div
            ref={track}
            className="relative h-44 cursor-pointer touch-none select-none overflow-hidden rounded-md border bg-secondary/40"
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.lane) return;
              const r = e.currentTarget.getBoundingClientRect();
              const ms = view.from + ((e.clientX - r.left) / r.width) * span;
              if (audio.current) seek(audio.current, Math.min(ms, lengthMs));
              setSelected(null);
            }}
          >
            {peaks === null ? (
              <Skeleton className="absolute inset-x-0 top-2 h-16 rounded-none" />
            ) : peaks === "missing" ? (
              <p className="absolute inset-x-0 top-6 text-center text-xs text-muted-foreground">
                The vocals track isn&apos;t available: analyse the song again to draw it.
              </p>
            ) : (
              <canvas ref={canvas} className="pointer-events-none absolute inset-x-0 top-2 h-16 w-full" aria-hidden />
            )}
            {ticks.map((ms) => (
              <div key={ms} className="pointer-events-none absolute inset-y-0 border-l border-foreground/10" style={{ left: x(ms) }} aria-hidden>
                <span className="absolute bottom-0.5 left-1 text-[10px] tabular-nums text-muted-foreground">{t(ms).replace(/\.0$/, "")}</span>
              </div>
            ))}
            <div data-lane="1" className="absolute inset-x-0 top-[6.25rem] h-9" />
            {lineWords.length > 0 && (
              <LineBar
                ref={lineBar}
                text={lineWords.map((w) => w.text).join(" ")}
                left={x(lineWords[0].startMs)}
                width={`${((lineWords[lineWords.length - 1].endMs - lineWords[0].startMs) / span) * 100}%`}
                range={`${t(lineWords[0].startMs)} to ${t(lineWords[lineWords.length - 1].endMs)}`}
                disabled={!!tap}
                onDragStart={startDrag}
                onDrag={(base, mode, dx) => {
                  const dms = (dx / dragWidth.current) * span;
                  setDraft(mode === "move" ? shiftLines(base, line, dms, follow, lengthMs) : lineDrag(base, line, mode, dms, lengthMs));
                }}
                onNudge={(dms) => commit(shiftLines(draft, line, dms, follow, lengthMs))}
                onSnap={snapLine}
              />
            )}
            {visible.map(({ w, i }) => (
              <WordBlock
                key={i}
                index={i}
                word={w}
                left={x(w.startMs)}
                width={`${((w.endMs - w.startMs) / span) * 100}%`}
                current={w.lineIndex === line}
                selected={selected === i}
                disabled={!!tap}
                onSelect={selectWord}
                onDragStart={startDrag}
                onDrag={dragWordAt}
                onNudge={nudgeWord}
                onZoom={zoomToWord}
              />
            ))}
            <Playhead audio={audio} from={view.from} span={span} />
          </div>

          {selected !== null && draft[selected] && !tap && (
            <WordPanel word={draft[selected]} onNudge={(mode, dms) => nudgeWord(selected, mode, dms)} onZoom={() => zoomToWord(selected)} />
          )}

          <div className="flex flex-wrap items-end gap-2">
            <Button variant="outline" size="sm" onClick={playLine} disabled={!!tap}>
              {playing && !tap ? <Pause aria-hidden /> : <Play aria-hidden />} {playing && !tap ? "Pause" : "Play line"}
            </Button>
            <div className="w-56">
              <Segmented
                label="Speed"
                value={rate}
                onChange={setRate}
                options={[
                  { value: "1", label: "1×" },
                  { value: "0.75", label: "0.75×" },
                  { value: "0.5", label: "0.5×" },
                ]}
              />
            </div>
            <Button size="sm" onClick={startTap} disabled={!!tap || !lineWords.length}>
              <Hand aria-hidden /> Tap along
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={realignLine}
              disabled={!!tap || dirty || !!busyRealign}
              title={dirty ? "Save or discard your changes first" : "The analyzer re-times this line within the stretch shown"}
            >
              <Wand2 aria-hidden /> {busyRealign ? "Re-aligning…" : "Re-align in this stretch"}
            </Button>
            <Button variant="ghost" size="sm" onClick={markChecked} disabled={!!tap || !lineWords.some((w) => w.guessed)}>
              <Check aria-hidden /> Mark line as right
            </Button>
          </div>

          {/* Placing whole lines: for lyrics that are far from where they're sung. */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-secondary/30 px-3 py-2">
            <span className="text-sm font-medium">Place lines</span>
            <Button variant="outline" size="sm" onClick={placeLine} disabled={!!tap} title="Play the song and press L as each line starts">
              <MapPin aria-hidden /> Start line at playhead <kbd className="ml-1 rounded border px-1 text-[10px]">L</kbd>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => snapLine(-1)} disabled={!!tap} title="Ctrl + ← on the line bar">
              <ArrowLeftToLine aria-hidden /> Next to previous line
            </Button>
            <Button variant="ghost" size="sm" onClick={() => snapLine(1)} disabled={!!tap} title="Ctrl + → on the line bar">
              Next to following line <ArrowRightToLine aria-hidden />
            </Button>
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="size-4 accent-foreground" />
              Bring later lines along
            </label>
            <p className="w-full text-xs text-muted-foreground">
              Play the song and press <kbd className="rounded border px-1 text-[10px]">L</kbd> as each line starts: the line moves there and the next line is
              selected, so one listen places them all. Then fix the words. A moved line pushes any line it runs into.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <Button variant="ghost" size="sm" aria-label="Zoom in" onClick={() => setView(clampView(view.from + span / 4, span / 2, lengthMs))}>
              <ZoomIn aria-hidden />
            </Button>
            <Button variant="ghost" size="sm" aria-label="Zoom out" onClick={() => setView(clampView(view.from - span / 2, span * 2, lengthMs))}>
              <ZoomOut aria-hidden />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setView(lineView(lineWords, lengthMs))}>
              Fit line
            </Button>
            <span className="ml-auto">
              {t(view.from)}–{t(view.to)} · line bar: drag to move, edges to stretch, ←/→ 10 ms, Shift 5 s, Ctrl next to a neighbour · drag a word or its edges
              (Shift on an edge squeezes the next word) · ←/→ nudge, Ctrl start, Alt end · double-click zoom · Ctrl + wheel zoom
            </span>
          </div>

          {realign && realign.lineIndex === line && realign.status === "failed" && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">Re-align didn&apos;t work: {realign.error}</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Dragging a block on the timeline (its middle moves it, its edges change its start or end): remembers where the
 * pointer went down and the words at that moment, and reports how far it has moved since (Shift held or not). A mouse
 * reports moves faster than the screen redraws, so they're applied at most once per frame, and the last one on release.
 */
function useBlockDrag(disabled: boolean, onStart: () => TimedWord[], onMove: (base: TimedWord[], mode: DragMode, dx: number, shift: boolean) => void) {
  const drag = useRef<{ x: number; mode: DragMode; base: TimedWord[]; dx: number; shift: boolean; raf: number } | null>(null);
  const apply = () => {
    const d = drag.current;
    if (!d) return;
    d.raf = 0;
    onMove(d.base, d.mode, d.dx, d.shift);
  };
  const begin = (e: React.PointerEvent, mode: DragMode) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, mode, base: onStart(), dx: 0, shift: false, raf: 0 };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.dx = e.clientX - d.x;
    d.shift = e.shiftKey;
    if (!d.raf) d.raf = requestAnimationFrame(apply);
  };
  const end = () => {
    const d = drag.current;
    if (d?.raf) {
      cancelAnimationFrame(d.raf);
      apply();
    }
    drag.current = null;
  };
  return { begin, move, end };
}
type BlockDrag = ReturnType<typeof useBlockDrag>;

/**
 * A block's start or end edge. Shown only once the block is wide enough to also grab its middle (container query in
 * `className`, e.g. `@min-[3rem]:block`); narrower (zoomed out), the whole block moves.
 */
function EdgeHandle({ edge, drag, className, outside = false }: { edge: "start" | "end"; drag: BlockDrag; className: string; outside?: boolean }) {
  // `outside`: just outside the block (the selected word), so a word only a few pixels wide can still be stretched.
  const side = outside ? (edge === "start" ? "-left-2.5" : "-right-2.5") : edge === "start" ? "left-0" : "right-0";
  return (
    <span
      aria-hidden
      className={cn("absolute inset-y-0 hidden cursor-ew-resize", side, className)}
      onPointerDown={(e) => drag.begin(e, edge)}
      onPointerMove={drag.move}
      onPointerUp={drag.end}
    />
  );
}

/** ←/→ on a block: handled here (not the page's skip 5 s), with -1 for ← and 1 for →. */
function handleArrows(e: React.KeyboardEvent, act: (dir: -1 | 1) => void) {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault();
  e.stopPropagation();
  act(e.key === "ArrowLeft" ? -1 : 1);
}

type LineBarHandle = { /** Take the keyboard (its line was picked in the list); not while disabled. */ focus: () => void };

/** The selected line as one bar: drag to move the whole line, drag an edge to stretch or squeeze it; ←/→ nudge it. */
function LineBar({
  ref,
  text,
  left,
  width,
  range,
  disabled,
  onDragStart,
  onDrag,
  onNudge,
  onSnap,
}: {
  ref?: React.Ref<LineBarHandle>;
  text: string;
  left: string;
  width: string;
  range: string;
  disabled: boolean;
  onDragStart: () => TimedWord[];
  onDrag: (base: TimedWord[], mode: DragMode, dx: number) => void;
  onNudge: (dms: number) => void;
  onSnap: (side: -1 | 1) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => !disabled && bar.current?.focus({ preventScroll: true }) }), [disabled]);
  const drag = useBlockDrag(disabled, onDragStart, (base, mode, dx) => onDrag(base, mode, dx));
  const edge = "w-2 bg-primary-foreground/0 group-hover:bg-primary-foreground/40 @min-[3rem]:block";
  return (
    <div
      ref={bar}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={`Whole line: ${text}`}
      aria-valuetext={range}
      aria-valuenow={0}
      title="Drag to move the whole line, an edge to stretch it (once zoomed in enough to show the edges). Keys: ←/→ 10 ms, Shift 5 s, Ctrl next to the previous / next line"
      className="group @container absolute top-[4.75rem] flex h-5 min-w-3 cursor-grab items-center overflow-hidden rounded bg-primary text-[11px] font-medium text-primary-foreground outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-ring"
      style={{ left, width }}
      onPointerDown={(e) => drag.begin(e, "move")}
      onPointerMove={drag.move}
      onPointerUp={drag.end}
      onPointerCancel={drag.end}
      onKeyDown={(e) => handleArrows(e, (dir) => (e.ctrlKey || e.metaKey ? onSnap(dir) : onNudge((e.shiftKey ? 5000 : 10) * dir)))}
    >
      <EdgeHandle edge="start" drag={drag} className={edge} />
      <span className="pointer-events-none truncate px-2.5">{text}</span>
      <EdgeHandle edge="end" drag={drag} className={edge} />
    </div>
  );
}

/**
 * One word on the timeline: drag to move (Shift: with the rest of its line), drag an edge to change start or end.
 * Memoised, with callbacks that take the word's index: only words whose place changed are redrawn.
 */
const WordBlock = memo(function WordBlock({
  index,
  word,
  left,
  width,
  current,
  selected,
  disabled,
  onSelect,
  onDragStart,
  onDrag,
  onNudge,
  onZoom,
}: {
  index: number;
  word: TimedWord;
  left: string;
  width: string;
  current: boolean;
  selected: boolean;
  disabled: boolean;
  onSelect: (i: number) => void;
  onDragStart: () => TimedWord[];
  onDrag: (i: number, base: TimedWord[], mode: DragMode, dx: number, ripple: boolean) => void;
  onNudge: (i: number, mode: DragMode, dms: number) => void;
  onZoom: (i: number) => void;
}) {
  const drag = useBlockDrag(
    disabled,
    () => {
      onSelect(index);
      return onDragStart();
    },
    (base, mode, dx, shift) => onDrag(index, base, mode, dx, shift),
  );
  const edge = selected
    ? "z-10 block w-2.5 rounded-sm bg-ring/70 hover:bg-ring"
    : "w-1.5 bg-foreground/0 group-hover:bg-foreground/20 @min-[2rem]:block";
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={`${word.text}${word.guessed ? " (guessed)" : ""}`}
      aria-valuetext={`${t(word.startMs)} to ${t(word.endMs)}`}
      aria-valuenow={word.startMs}
      className={cn(
        "group @container absolute top-[6.25rem] flex h-9 min-w-1.5 cursor-grab items-center rounded-md border text-xs outline-none active:cursor-grabbing",
        selected ? "z-10 overflow-visible" : "overflow-hidden",
        current ? "bg-card" : "bg-card/60 text-muted-foreground",
        word.guessed ? "border-dashed border-amber-600 bg-amber-50 text-amber-900" : "border-foreground/25",
        selected && "ring-2 ring-ring",
        "focus-visible:ring-2 focus-visible:ring-ring",
      )}
      style={{ left, width }}
      onPointerDown={(e) => drag.begin(e, "move")}
      onPointerMove={drag.move}
      onPointerUp={drag.end}
      onPointerCancel={drag.end}
      onFocus={() => onSelect(index)}
      onDoubleClick={() => onZoom(index)}
      onKeyDown={(e) =>
        handleArrows(e, (dir) => onNudge(index, e.ctrlKey || e.metaKey ? "start" : e.altKey ? "end" : "move", (e.shiftKey ? 100 : 10) * dir))
      }
    >
      <EdgeHandle edge="start" drag={drag} className={edge} outside={selected} />
      <span className="pointer-events-none truncate px-2">{word.text}</span>
      <EdgeHandle edge="end" drag={drag} className={edge} outside={selected} />
    </div>
  );
});

/**
 * The selected word, for words too short to drag: its times, and buttons that move its start or end by 10 ms (100 ms
 * with Shift held), pushing into a neighbour packed against it.
 */
function WordPanel({ word, onNudge, onZoom }: { word: TimedWord; onNudge: (mode: DragMode, dms: number) => void; onZoom: () => void }) {
  const step = (e: React.MouseEvent, dir: -1 | 1) => (e.shiftKey ? 100 : 10) * dir;
  const pair = (mode: "start" | "end", label: string) => (
    <span className="flex items-center gap-1">
      <span className="text-muted-foreground">{label}</span>
      <Button variant="outline" size="icon" className="size-7" aria-label={`${label} earlier`} title="10 ms earlier (Shift: 100 ms)" onClick={(e) => onNudge(mode, step(e, -1))}>
        <Minus aria-hidden />
      </Button>
      <Button variant="outline" size="icon" className="size-7" aria-label={`${label} later`} title="10 ms later (Shift: 100 ms)" onClick={(e) => onNudge(mode, step(e, 1))}>
        <Plus aria-hidden />
      </Button>
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-secondary/30 px-3 py-2 text-sm" aria-label="Selected word">
      <span>
        <strong>&ldquo;{word.text}&rdquo;</strong>{" "}
        <span className="tabular-nums text-muted-foreground">
          {exact(word.startMs)}–{exact(word.endMs)} · {word.endMs - word.startMs} ms
        </span>
      </span>
      {pair("start", "Start")}
      {pair("end", "End")}
      <Button variant="ghost" size="sm" onClick={onZoom} title="Or double-click the word">
        <ZoomIn aria-hidden /> Zoom to word
      </Button>
    </div>
  );
}

/** The list of lines (memoised: playing, zooming or dragging on the timeline doesn't redraw it). */
const LineList = memo(function LineList({
  rows,
  line,
  checked,
  disabled,
  onPick,
}: {
  rows: { l: number; words: TimedWord[] }[];
  line: number;
  checked: number[];
  disabled: boolean;
  onPick: (l: number) => void;
}) {
  return (
    <ol className="flex max-h-[26rem] flex-col gap-0.5 overflow-y-auto pr-1 text-sm" aria-label="Lines">
      {rows.map(({ l, words: ws }) => (
        <li key={l}>
          <button
            type="button"
            onClick={() => onPick(l)}
            disabled={disabled}
            aria-current={l === line ? "true" : undefined}
            className={cn(
              "flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left",
              l === line ? "bg-secondary font-medium" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
            )}
          >
            <span className="w-10 shrink-0 text-[11px] tabular-nums text-muted-foreground">{t(ws[0]?.startMs ?? 0).split(".")[0]}</span>
            <span className="min-w-0 flex-1">
              {ws.map((w) => (
                <span key={w.wordIndex} className={cn(w.guessed && "rounded bg-amber-50 px-0.5 text-amber-900")}>
                  {w.text}{" "}
                </span>
              ))}
            </span>
            {!ws.some((w) => w.guessed) && checked.includes(l) && <Check className="size-3.5 shrink-0 text-emerald-600" aria-label="checked" />}
          </button>
        </li>
      ))}
    </ol>
  );
});

/**
 * The selected line's words, with the one being sung underlined (or, while tapping, the next one to tap). Follows the
 * audio itself and redraws only when the sung word changes.
 */
function SungLine({ words, tapNext, audio }: { words: TimedWord[]; tapNext: number | null; audio: React.RefObject<HTMLAudioElement | null> }) {
  const [sung, setSung] = useState(-1);
  const sungNow = useRef(-1);
  const wordsNow = useRef(words);
  useEffect(() => {
    wordsNow.current = words;
  });
  useMediaFrames(audio, (ms) => {
    const k = wordsNow.current.findIndex((w) => ms >= w.startMs && ms < w.endMs);
    if (k !== sungNow.current) {
      sungNow.current = k;
      setSung(k);
    }
  });
  return (
    <p className="text-lg font-medium">
      {words.map((w, k) => (
        <span
          key={w.wordIndex}
          className={cn(
            "mr-1.5 rounded px-0.5",
            w.guessed && "bg-amber-50 text-amber-900",
            tapNext === k && "bg-primary text-primary-foreground",
            tapNext === null && sung === k && "underline decoration-2 underline-offset-4",
          )}
        >
          {w.text}
        </span>
      ))}
    </p>
  );
}

/** The playhead: moves its own style every frame (no React redraws), and again when the view changes. */
function Playhead({ audio, from, span }: { audio: React.RefObject<HTMLAudioElement | null>; from: number; span: number }) {
  const el = useRef<HTMLDivElement>(null);
  const view = useRef({ from, span });
  const place = (ms: number) => {
    const d = el.current;
    if (!d) return;
    const { from: f, span: s } = view.current;
    const inView = ms >= f && ms <= f + s;
    d.style.display = inView ? "" : "none";
    if (inView) d.style.left = `${((ms - f) / s) * 100}%`;
  };
  useLayoutEffect(() => {
    view.current = { from, span };
    place((audio.current?.currentTime ?? 0) * 1000);
  });
  useMediaFrames(audio, place);
  return <div ref={el} className="pointer-events-none absolute inset-y-0 w-0.5 bg-destructive" style={{ display: "none" }} aria-hidden />;
}
