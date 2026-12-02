"use client";

import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  ChevronRight,
  Hand,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Save,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Segmented } from "@/components/captions/controls";
import { isTypingTarget } from "@/components/shell/events";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { cssVar } from "@/lib/theme";
import { cn, formatMs } from "@/lib/utils";

// The timing editor on the song page (.claude/docs/build-status.md, "Timing editor").
// - Words the analyzer guessed (it couldn't hear them, so it spread them evenly over a gap) are marked; "Next to
//   check" goes from one to the next.
// - Tap along: play the line (slower if you like) and tap Space as each word starts; one more tap ends the last word.
// - Drag a word's block to move it, its edges to change its start or end; Shift-drag moves the rest of the line too.
//   Arrow keys nudge the selected word (10 ms, Shift 100 ms).
// - Re-align this line: the analyzer re-times the line within the stretch shown on the timeline.
// Nothing is saved until Save; Undo (or Ctrl+Z) steps back.

export type TimedWord = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; guessed: boolean };
type Realign = { lineIndex: number; status: "queued" | "running" | "done" | "failed"; error?: string } | null;
type View = { from: number; to: number };

const MIN_WORD = 40; // ms
const TAP_LAG = 80; // ms of real time people tap late, taken off each tap
const MIN_SPAN = 1500;

/** The line being fixed, per song: the editor starts fresh after Save or a re-align, but stays on that line. */
const lastLine = new Map<string, number>();

/** Seek or set the speed of the page's player (helpers, so the editor never writes to a value it was given). */
const seek = (el: HTMLMediaElement, ms: number) => {
  el.currentTime = Math.max(ms, 0) / 1000;
};
const setSpeed = (el: HTMLMediaElement, rate: number) => {
  el.playbackRate = rate;
};

const t = (ms: number) => formatMs(Math.max(ms, 0)).replace(/(\.\d)\d*$/, "$1");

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

/** The vocals' loudness, 100 values a second, for the waveform (decoded once in the browser). */
function useVocalPeaks(songId: string) {
  const [peaks, setPeaks] = useState<Float32Array | null | "missing">(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch(`/api/songs/${songId}/audio?track=vocals`);
      if (!res.ok) return alive && setPeaks("missing");
      const ctx = new AudioContext();
      try {
        const audio = await ctx.decodeAudioData(await res.arrayBuffer());
        const data = audio.getChannelData(0);
        const per = Math.round(audio.sampleRate / 100);
        const out = new Float32Array(Math.ceil(data.length / per));
        for (let b = 0; b < out.length; b++) {
          let max = 0;
          for (let i = b * per, end = Math.min(i + per, data.length); i < end; i++) max = Math.max(max, Math.abs(data[i]));
          out[b] = max;
        }
        if (alive) setPeaks(out);
      } catch {
        if (alive) setPeaks("missing");
      } finally {
        ctx.close();
      }
    })();
    return () => {
      alive = false;
    };
  }, [songId]);
  return peaks;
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
  const remembered = lastLine.get(songId);
  const firstGuess =
    remembered !== undefined && words.some((w) => w.lineIndex === remembered)
      ? remembered
      : (words.find((w) => w.guessed)?.lineIndex ?? words[0]?.lineIndex ?? 0);
  const [line, setLine] = useState(firstGuess);
  const [view, setView] = useState<View>(() =>
    lineView(
      words.filter((w) => w.lineIndex === firstGuess),
      lengthMs,
    ),
  );
  const [rate, setRate] = useState<"1" | "0.75" | "0.5">("1");
  // When a line moves, the lines after it move by the same amount (for a song that's off by the same amount from some
  // point on). Off: only this line moves, pushing any line it runs into.
  const [follow, setFollow] = useState(false);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tap, setTap] = useState<{ next: number; snapshot: TimedWord[] } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // Bumped when a line is picked in the list, so its bar on the timeline takes the keyboard (←/→, Shift, Ctrl).
  const [barFocus, setBarFocus] = useState(0);
  const [saving, setSaving] = useState(false);
  const peaks = useVocalPeaks(songId);
  const track = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stopAt = useRef<number | null>(null);
  const latest = useRef({ draft, tap, line, view, follow, rate });
  useEffect(() => {
    latest.current = { draft, tap, line, view, follow, rate };
  });

  const lines = [...new Set(draft.map((w) => w.lineIndex))].sort((a, b) => a - b);
  const idx = draft.map((w, i) => ({ w, i })).filter((x) => x.w.lineIndex === line);
  const lineWords = idx.map((x) => x.w);
  const guessCount = draft.filter((w) => w.guessed).length;
  const changed = draft.filter((w, i) => w.startMs !== words[i]?.startMs || w.endMs !== words[i]?.endMs);
  const dirty = changed.length > 0 || checked.length > 0;
  const span = view.to - view.from;
  const busyRealign = realign && (realign.status === "queued" || realign.status === "running");

  /** Record the current state for Undo, then apply a change. */
  function commit(next: TimedWord[], nextChecked = checked) {
    setHistory((h) => [...h.slice(-49), { draft, checked }]);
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
    lastLine.set(songId, l);
    if (focusBar) setBarFocus((n) => n + 1);
    setLine(l);
    setSelected(null);
    setView(
      lineView(
        draft.filter((w) => w.lineIndex === l),
        lengthMs,
      ),
    );
  }

  // Playhead, stopping at the end of "Play line", and the speed.
  // Follows the audio frame by frame while it plays, including when it was already playing as this view opened
  // (started in Follow along, or the editor was re-created mid-song): not only from the next "play" event.
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    let raf = 0;
    let running = false;
    const tick = () => {
      const ms = el.currentTime * 1000;
      setNow(ms);
      setPlaying(!el.paused);
      if (stopAt.current !== null && ms >= stopAt.current) {
        el.pause();
        stopAt.current = null;
      }
      if (el.paused) running = false;
      else raf = requestAnimationFrame(tick);
    };
    const follow = () => {
      if (running || el.paused) return;
      running = true;
      raf = requestAnimationFrame(tick);
    };
    const onPause = () => {
      cancelAnimationFrame(raf);
      running = false;
      setPlaying(false);
      setNow(el.currentTime * 1000);
    };
    const onSeeked = () => setNow(el.currentTime * 1000);
    // "playing" also fires after buffering; "timeupdate" is a safety net if the frame loop ever stopped.
    el.addEventListener("play", follow);
    el.addEventListener("playing", follow);
    el.addEventListener("timeupdate", follow);
    el.addEventListener("pause", onPause);
    el.addEventListener("seeked", onSeeked);
    // Already playing, or paused somewhere: show it right away (in a frame, not during the effect).
    raf = requestAnimationFrame(tick);
    running = true;
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("play", follow);
      el.removeEventListener("playing", follow);
      el.removeEventListener("timeupdate", follow);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("seeked", onSeeked);
      setSpeed(el, 1);
    };
  }, [audio]);
  useEffect(() => {
    if (audio.current) setSpeed(audio.current, Number(rate));
  }, [rate, audio]);

  // Follow the playhead: keep it in view while playing.
  useEffect(() => {
    if (!playing || (now >= view.from && now <= view.to)) return;
    const id = requestAnimationFrame(() => setView((v) => clampView(now - (v.to - v.from) * 0.2, v.to - v.from, lengthMs)));
    return () => cancelAnimationFrame(id);
  }, [now, playing, view, lengthMs]);

  // Draw the vocals' waveform for the view.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !(peaks instanceof Float32Array)) return;
    const w = c.clientWidth * devicePixelRatio;
    const h = c.clientHeight * devicePixelRatio;
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = cssVar("--muted-foreground");
    const per = (span / 10 / w) * 1; // peak buckets (10 ms each) per pixel
    for (let x = 0; x < w; x++) {
      const a = Math.floor(view.from / 10 + x * per);
      const b = Math.max(a + 1, Math.floor(view.from / 10 + (x + 1) * per));
      let m = 0;
      for (let k = a; k < b && k < peaks.length; k++) m = Math.max(m, peaks[k]);
      const bar = Math.max(1, Math.min(1, m * 1.6) * h * 0.95);
      g.fillRect(x, (h - bar) / 2, 1, bar);
    }
  }, [peaks, view, span]);

  // Wheel on the timeline: Ctrl/⌘ zooms around the pointer, otherwise scrolls along.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = latest.current.view;
      const s = v.to - v.from;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const at = v.from + ((e.clientX - r.left) / r.width) * s;
        const next = s * Math.pow(1.0015, e.deltaY);
        setView(clampView(at - (at - v.from) * (next / s), next, lengthMs));
      } else {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        setView(clampView(v.from + (d / r.width) * s, s, lengthMs));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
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
    setHistory((h) => [...h.slice(-49), { draft, checked }]);
    stopAt.current = null;
    seek(el, view.from);
    el.play().catch(() => undefined);
  }
  function tapNow() {
    const el = audio.current;
    const { tap: tp, draft: d, line: l } = latest.current;
    if (!el || !tp) return;
    const at = Math.round(el.currentTime * 1000 - TAP_LAG * el.playbackRate);
    const positions = d.map((w, i) => (w.lineIndex === l ? i : -1)).filter((i) => i >= 0);
    const next = [...d];
    if (tp.next < positions.length) {
      const i = positions[tp.next];
      // The word before (in this line, or the previous line's last word) must start earlier: it's shortened to make room.
      const before = i > 0 ? next[i - 1] : null;
      const start = Math.max(at, before ? before.startMs + MIN_WORD + 20 : 0);
      if (before && before.endMs > start - 20 && (tp.next === 0 || before.lineIndex !== l)) {
        next[i - 1] = { ...before, endMs: Math.max(before.startMs + MIN_WORD, start - 20) };
      }
      const length = next[i].endMs - next[i].startMs;
      next[i] = { ...next[i], startMs: start, endMs: start + length, guessed: false };
      if (tp.next > 0) {
        const p = positions[tp.next - 1];
        next[p] = { ...next[p], endMs: Math.max(next[p].startMs + MIN_WORD, start - 20) };
      }
      setDraft(next);
      setTap({ ...tp, next: tp.next + 1 });
    } else {
      // The extra tap: where the last word ends.
      const p = positions[positions.length - 1];
      next[p] = { ...next[p], endMs: Math.max(next[p].startMs + MIN_WORD, at) };
      setDraft(next);
      endTap(next);
    }
  }
  function finishTap() {
    endTap(latest.current.draft);
  }
  /**
   * Stop tapping: words not tapped keep their length and are pushed after the last tapped one, in order, and the line
   * doesn't run into the next line (its words are squeezed to fit before it if needed).
   */
  function endTap(d: TimedWord[]) {
    const el = audio.current;
    el?.pause();
    const l = latest.current.line;
    const positions = d.map((w, i) => (w.lineIndex === l ? i : -1)).filter((i) => i >= 0);
    const next = [...d];
    for (let k = 1; k < positions.length; k++) {
      const prev = next[positions[k - 1]];
      const cur = next[positions[k]];
      if (cur.startMs < prev.endMs) {
        const length = cur.endMs - cur.startMs;
        next[positions[k]] = { ...cur, startMs: prev.endMs, endMs: prev.endMs + length };
      }
    }
    const lastPos = positions[positions.length - 1];
    const limit = lastPos < next.length - 1 ? next[lastPos + 1].startMs : lengthMs;
    for (let k = positions.length - 1; k >= 0; k--) {
      const i = positions[k];
      const cap = k === positions.length - 1 ? limit : next[positions[k + 1]].startMs;
      if (next[i].endMs > cap) next[i] = { ...next[i], endMs: Math.max(cap, next[i].startMs + MIN_WORD) };
      if (next[i].endMs > cap) next[i] = { ...next[i], startMs: cap - MIN_WORD, endMs: cap };
    }
    setDraft(next);
    setTap(null);
  }
  function cancelTap() {
    const { tap: tp } = latest.current;
    audio.current?.pause();
    if (tp) setDraft(tp.snapshot);
    setTap(null);
  }

  // Keys: tapping (Space taps, Enter finishes, Esc cancels) wins over the page's play / pause; Ctrl+Z undoes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  });

  // ---------- Dragging and nudging ----------
  function bounds(d: TimedWord[], i: number) {
    return { prevEnd: i > 0 ? d[i - 1].endMs : 0, nextStart: i < d.length - 1 ? d[i + 1].startMs : lengthMs };
  }
  /**
   * Move a whole line by `delta` ms; with `follow`, every line after it too. A line it runs into is pushed along (later
   * lines later, earlier lines earlier), so lines never overlap and a line can be moved past where its neighbours were.
   */
  function shiftLines(base: TimedWord[], l: number, delta: number, withFollowing: boolean) {
    const order = [...new Set(base.map((w) => w.lineIndex))];
    const span = new Map<number, [number, number]>(); // line -> [first, last] index (a line's words are together)
    base.forEach((w, k) => {
      const r = span.get(w.lineIndex);
      span.set(w.lineIndex, r ? [r[0], k] : [k, k]);
    });
    const k = order.indexOf(l);
    if (k < 0) return base;
    const moved = withFollowing ? order.slice(k) : [l];
    const first = base[span.get(moved[0])![0]];
    const last = base[span.get(moved[moved.length - 1])![1]];
    const shift = Math.round(Math.min(Math.max(delta, -first.startMs), lengthMs - last.endMs));
    const d = [...base];
    const move = (line: number, by: number, mark: boolean) => {
      const [a, b] = span.get(line)!;
      for (let i = a; i <= b; i++) d[i] = { ...d[i], startMs: d[i].startMs + by, endMs: d[i].endMs + by, ...(mark ? { guessed: false } : {}) };
    };
    for (const m of moved) move(m, shift, m === l);
    const GAP = 20;
    // Later lines this one now runs into: pushed later.
    for (let j = k + 1; j < order.length; j++) {
      const prevEnd = d[span.get(order[j - 1])![1]].endMs;
      const start = d[span.get(order[j])![0]].startMs;
      if (start >= prevEnd + GAP) break;
      move(order[j], Math.min(prevEnd + GAP - start, lengthMs - d[span.get(order[j])![1]].endMs), false);
    }
    // Earlier lines it now runs into: pushed earlier (not before 0).
    for (let j = k - 1; j >= 0; j--) {
      const nextStart = d[span.get(order[j + 1])![0]].startMs;
      const end = d[span.get(order[j])![1]].endMs;
      if (end <= nextStart - GAP) break;
      move(order[j], -Math.min(end - (nextStart - GAP), d[span.get(order[j])![0]].startMs), false);
    }
    return d;
  }

  /** Move the selected line next to a neighbour: right after the previous line (-1) or right before the next one (1). */
  function snapLine(side: -1 | 1) {
    const pos = draft.map((w, k) => (w.lineIndex === line ? k : -1)).filter((k) => k >= 0);
    if (!pos.length) return;
    const first = pos[0];
    const last = pos[pos.length - 1];
    if (side === -1) {
      const target = first > 0 ? draft[first - 1].endMs + 100 : 0;
      commit(shiftLines(draft, line, target - draft[first].startMs, follow));
    } else if (last < draft.length - 1) {
      commit(shiftLines(draft, line, draft[last + 1].startMs - 100 - draft[last].endMs, false));
    }
  }

  /**
   * Place the selected line so it starts at the playhead (key L): play the song and press L as each line starts; the
   * next line is then selected, so a whole song can be placed in one listen. Taken a little earlier for reaction time.
   */
  function placeLine() {
    const el = audio.current;
    const { draft: d, line: l, follow: f } = latest.current;
    const words = d.filter((w) => w.lineIndex === l);
    if (!el || !words.length) return;
    const at = Math.max(Math.round(el.currentTime * 1000 - TAP_LAG * el.playbackRate), 0);
    setHistory((h) => [...h.slice(-49), { draft: d, checked }]);
    setDraft(shiftLines(d, l, at - words[0].startMs, f));
    const order = [...new Set(d.map((w) => w.lineIndex))];
    const next = order[order.indexOf(l) + 1];
    if (next !== undefined) {
      lastLine.set(songId, next);
      setLine(next);
      setSelected(null);
    }
  }

  /**
   * Change a whole line: "move" shifts every word; "start" / "end" stretch or squeeze the line from that end, scaling
   * the words' times and gaps. It stays between the previous line's last word and the next line's first.
   */
  function lineDrag(base: TimedWord[], l: number, mode: "move" | "start" | "end", dms: number) {
    const pos = base.map((w, k) => (w.lineIndex === l ? k : -1)).filter((k) => k >= 0);
    if (!pos.length) return base;
    const first = pos[0];
    const last = pos[pos.length - 1];
    const s0 = base[first].startMs;
    const e0 = base[last].endMs;
    const prevEnd = first > 0 ? base[first - 1].endMs : 0;
    const nextStart = last < base.length - 1 ? base[last + 1].startMs : lengthMs;
    const minLength = MIN_WORD * pos.length;
    const d = [...base];
    if (mode === "move") {
      const shift = Math.round(Math.min(Math.max(dms, prevEnd - s0), nextStart - e0));
      for (const k of pos) d[k] = { ...base[k], startMs: base[k].startMs + shift, endMs: base[k].endMs + shift, guessed: false };
      return d;
    }
    const s1 = mode === "start" ? Math.min(Math.max(s0 + dms, prevEnd), e0 - minLength) : s0;
    const e1 = mode === "end" ? Math.max(Math.min(e0 + dms, nextStart), s0 + minLength) : e0;
    const scale = (e1 - s1) / Math.max(e0 - s0, 1);
    const at = (ms: number) => Math.round(s1 + (ms - s0) * scale);
    for (const k of pos) d[k] = { ...base[k], startMs: at(base[k].startMs), endMs: Math.max(at(base[k].endMs), at(base[k].startMs) + 10), guessed: false };
    return d;
  }

  /** Apply a drag: "move" keeps the length; Shift ("ripple") moves the rest of the line along. */
  function drag(base: TimedWord[], i: number, mode: "move" | "start" | "end", dms: number, ripple: boolean) {
    const d = [...base];
    const w = base[i];
    const { prevEnd, nextStart } = bounds(base, i);
    if (mode === "move" && ripple) {
      const rest = base.map((x, k) => (k >= i && x.lineIndex === w.lineIndex ? k : -1)).filter((k) => k >= 0);
      const lastK = rest[rest.length - 1];
      const after = lastK < base.length - 1 ? base[lastK + 1].startMs : lengthMs;
      const shift = Math.min(Math.max(dms, prevEnd - w.startMs), after - base[lastK].endMs);
      for (const k of rest) d[k] = { ...base[k], startMs: base[k].startMs + shift, endMs: base[k].endMs + shift, guessed: false };
    } else if (mode === "move") {
      const length = w.endMs - w.startMs;
      const s = Math.min(Math.max(w.startMs + dms, prevEnd), nextStart - length);
      d[i] = { ...w, startMs: Math.round(s), endMs: Math.round(s + length), guessed: false };
    } else if (mode === "start") {
      d[i] = { ...w, startMs: Math.round(Math.min(Math.max(w.startMs + dms, prevEnd), w.endMs - MIN_WORD)), guessed: false };
    } else {
      d[i] = { ...w, endMs: Math.round(Math.min(Math.max(w.endMs + dms, w.startMs + MIN_WORD), nextStart)), guessed: false };
    }
    return d;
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
  const tapWord = tap ? lineWords[tap.next] : null;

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
        <ol className="flex max-h-[26rem] flex-col gap-0.5 overflow-y-auto pr-1 text-sm" aria-label="Lines">
          {lines.map((l) => {
            const ws = draft.filter((w) => w.lineIndex === l);
            const guessed = ws.some((w) => w.guessed);
            return (
              <li key={l}>
                <button
                  type="button"
                  onClick={() => selectLine(l, true)}
                  disabled={!!tap}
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
                  {!guessed && checked.includes(l) && <Check className="size-3.5 shrink-0 text-emerald-600" aria-label="checked" />}
                </button>
              </li>
            );
          })}
        </ol>

        {/* The selected line */}
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-lg font-medium">
            {lineWords.map((w, k) => (
              <span
                key={w.wordIndex}
                className={cn(
                  "mr-1.5 rounded px-0.5",
                  w.guessed && "bg-amber-50 text-amber-900",
                  tap && k === tap.next && "bg-primary text-primary-foreground",
                  !tap && now >= w.startMs && now < w.endMs && "underline decoration-2 underline-offset-4",
                )}
              >
                {w.text}
              </span>
            ))}
          </p>

          {tap && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-primary bg-secondary/50 px-3 py-2 text-sm" role="status">
              <Hand className="size-4 shrink-0" aria-hidden />
              {tapWord ? (
                <span>
                  Tap <kbd className="rounded border bg-background px-1.5 text-xs">Space</kbd> as <strong>&ldquo;{tapWord.text}&rdquo;</strong> starts (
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
                text={lineWords.map((w) => w.text).join(" ")}
                left={x(lineWords[0].startMs)}
                width={`${((lineWords[lineWords.length - 1].endMs - lineWords[0].startMs) / span) * 100}%`}
                range={`${t(lineWords[0].startMs)} to ${t(lineWords[lineWords.length - 1].endMs)}`}
                disabled={!!tap}
                focusSignal={barFocus}
                onDragStart={() => {
                  setHistory((h) => [...h.slice(-49), { draft, checked }]);
                  return draft;
                }}
                onDrag={(base, mode, dx) => {
                  const r = track.current!.getBoundingClientRect();
                  const dms = (dx / r.width) * span;
                  setDraft(mode === "move" ? shiftLines(base, line, dms, follow) : lineDrag(base, line, mode, dms));
                }}
                onNudge={(dms) => commit(shiftLines(draft, line, dms, follow))}
                onSnap={snapLine}
              />
            )}
            {visible.map(({ w, i }) => (
              <WordBlock
                key={i}
                word={w}
                left={x(w.startMs)}
                width={`${((w.endMs - w.startMs) / span) * 100}%`}
                current={w.lineIndex === line}
                selected={selected === i}
                disabled={!!tap}
                onSelect={() => {
                  setSelected(i);
                  if (w.lineIndex !== line) {
                    lastLine.set(songId, w.lineIndex);
                    setLine(w.lineIndex);
                  }
                }}
                onDragStart={() => {
                  setHistory((h) => [...h.slice(-49), { draft, checked }]);
                  return draft;
                }}
                onDrag={(base, mode, dx, ripple) => {
                  const r = track.current!.getBoundingClientRect();
                  setDraft(drag(base, i, mode, (dx / r.width) * span, ripple));
                }}
                onNudge={(dms) => commit(drag(draft, i, "move", dms, false))}
              />
            ))}
            {now >= view.from && now <= view.to && (
              <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-destructive" style={{ left: x(now) }} aria-hidden />
            )}
          </div>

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
              · ←/→ nudge · Ctrl + wheel zoom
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

/** The selected line as one bar: drag to move the whole line, drag an edge to stretch or squeeze it; ←/→ nudge it. */
function LineBar({
  text,
  left,
  width,
  range,
  disabled,
  onDragStart,
  onDrag,
  onNudge,
  onSnap,
  focusSignal,
}: {
  text: string;
  left: string;
  width: string;
  range: string;
  disabled: boolean;
  /** Changes when the bar should take the keyboard (its line was picked in the list). */
  focusSignal: number;
  onDragStart: () => TimedWord[];
  onDrag: (base: TimedWord[], mode: "move" | "start" | "end", dx: number) => void;
  onNudge: (dms: number) => void;
  onSnap: (side: -1 | 1) => void;
}) {
  const drag = useRef<{ x: number; mode: "move" | "start" | "end"; base: TimedWord[] } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusSignal && !disabled) bar.current?.focus({ preventScroll: true });
  }, [focusSignal, disabled]);
  const begin = (e: React.PointerEvent, mode: "move" | "start" | "end") => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, mode, base: onDragStart() };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) onDrag(d.base, d.mode, e.clientX - d.x);
  };
  const end = () => (drag.current = null);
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
      onPointerDown={(e) => begin(e, "move")}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation(); // not the page's skip 5 s
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        if (e.ctrlKey || e.metaKey) onSnap(dir);
        else onNudge((e.shiftKey ? 5000 : 10) * dir);
      }}
    >
      <span
        aria-hidden
        // Edges only once the bar is wide enough to also grab its middle; narrower (zoomed out), the whole bar moves.
        className="absolute inset-y-0 left-0 hidden w-2 cursor-ew-resize bg-primary-foreground/0 group-hover:bg-primary-foreground/40 @min-[3rem]:block"
        onPointerDown={(e) => begin(e, "start")}
        onPointerMove={move}
        onPointerUp={end}
      />
      <span className="pointer-events-none truncate px-2.5">{text}</span>
      <span
        aria-hidden
        className="absolute inset-y-0 right-0 hidden w-2 cursor-ew-resize bg-primary-foreground/0 group-hover:bg-primary-foreground/40 @min-[3rem]:block"
        onPointerDown={(e) => begin(e, "end")}
        onPointerMove={move}
        onPointerUp={end}
      />
    </div>
  );
}

/** One word on the timeline: drag to move (Shift: with the rest of its line), drag an edge to change start or end. */
function WordBlock({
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
}: {
  word: TimedWord;
  left: string;
  width: string;
  current: boolean;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  onDragStart: () => TimedWord[];
  onDrag: (base: TimedWord[], mode: "move" | "start" | "end", dx: number, ripple: boolean) => void;
  onNudge: (dms: number) => void;
}) {
  const drag = useRef<{ x: number; mode: "move" | "start" | "end"; base: TimedWord[] } | null>(null);
  const begin = (e: React.PointerEvent, mode: "move" | "start" | "end") => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect();
    drag.current = { x: e.clientX, mode, base: onDragStart() };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) onDrag(d.base, d.mode, e.clientX - d.x, e.shiftKey);
  };
  const end = () => (drag.current = null);
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={`${word.text}${word.guessed ? " (guessed)" : ""}`}
      aria-valuetext={`${t(word.startMs)} to ${t(word.endMs)}`}
      aria-valuenow={word.startMs}
      className={cn(
        "group @container absolute top-[6.25rem] flex h-9 min-w-1.5 cursor-grab items-center overflow-hidden rounded-md border text-xs outline-none active:cursor-grabbing",
        current ? "bg-card" : "bg-card/60 text-muted-foreground",
        word.guessed ? "border-dashed border-amber-600 bg-amber-50 text-amber-900" : "border-foreground/25",
        selected && "ring-2 ring-ring",
        "focus-visible:ring-2 focus-visible:ring-ring",
      )}
      style={{ left, width }}
      onPointerDown={(e) => begin(e, "move")}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onFocus={onSelect}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation(); // not the page's skip 5 s
        onNudge((e.shiftKey ? 100 : 10) * (e.key === "ArrowLeft" ? -1 : 1));
      }}
    >
      <span
        aria-hidden
        // Edges only when the block is wide enough to also grab its middle; narrower, it just moves.
        className="absolute inset-y-0 left-0 hidden w-1.5 cursor-ew-resize bg-foreground/0 group-hover:bg-foreground/20 @min-[2rem]:block"
        onPointerDown={(e) => begin(e, "start")}
        onPointerMove={move}
        onPointerUp={end}
      />
      <span className="pointer-events-none truncate px-2">{word.text}</span>
      <span
        aria-hidden
        className="absolute inset-y-0 right-0 hidden w-1.5 cursor-ew-resize bg-foreground/0 group-hover:bg-foreground/20 @min-[2rem]:block"
        onPointerDown={(e) => begin(e, "end")}
        onPointerMove={move}
        onPointerUp={end}
      />
    </div>
  );
}
