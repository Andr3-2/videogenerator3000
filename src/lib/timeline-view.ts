/**
 * The window of a timeline you're looking at, shared by every zoomable timeline (the clip trim editor, the timing
 * editor, Generate clips' waveform, Generate video's tracks), so zooming and scrolling feel the same everywhere:
 * Ctrl/⌘ + wheel (or a pinch) zooms around the pointer, the wheel scrolls along, − / + zoom around the playhead.
 */
export type View = { from: number; to: number };

/** A view `span` long starting at `from`, kept inside the song/clip and no narrower than `minSpan`. */
export function clampView(from: number, span: number, lengthMs: number, minSpan: number): View {
  const s = Math.min(Math.max(span, Math.min(minSpan, lengthMs)), lengthMs);
  const f = Math.min(Math.max(from, 0), lengthMs - s);
  return { from: f, to: f + s };
}

/** Zoom by `factor` (< 1 in, > 1 out) keeping `atMs` where it is on screen. */
export function zoomAround(v: View, atMs: number, factor: number, lengthMs: number, minSpan: number): View {
  const span = v.to - v.from;
  const next = span * factor;
  const at = Math.min(Math.max(atMs, v.from), v.to);
  return clampView(at - (at - v.from) * (next / span), next, lengthMs, minSpan);
}

/** One wheel event: Ctrl/⌘ (a pinch sends Ctrl) zooms around the pointer, otherwise it scrolls along. */
export function wheelView(
  v: View,
  e: { deltaX: number; deltaY: number; ctrlKey: boolean; metaKey: boolean },
  pointerFrac: number,
  widthPx: number,
  lengthMs: number,
  minSpan: number,
): View {
  const span = v.to - v.from;
  if (e.ctrlKey || e.metaKey) return zoomAround(v, v.from + pointerFrac * span, Math.pow(1.0015, e.deltaY), lengthMs, minSpan);
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  // The content moves with the fingers on a trackpad (a mouse notch is about 100 px).
  return clampView(v.from + (d / Math.max(widthPx, 1)) * span, span, lengthMs, minSpan);
}

/** A view around a stretch: it takes about a third of the view (at least `least` shown). */
export function fitView(r: { startMs: number; endMs: number }, lengthMs: number, minSpan: number, least = 20_000): View {
  const span = Math.min(Math.max((r.endMs - r.startMs) * 3, least), lengthMs);
  return clampView((r.startMs + r.endMs) / 2 - span / 2, span, lengthMs, minSpan);
}

/** Move the view so `ms` is in it (at a fifth from the left) when it isn't; the same view otherwise. */
export function follow(v: View, ms: number, lengthMs: number, minSpan: number): View {
  if (ms >= v.from && ms <= v.to) return v;
  const span = v.to - v.from;
  return clampView(ms - span * 0.2, span, lengthMs, minSpan);
}

/** Tick spacing that gives about six labels across the view. */
export function tickStep(span: number) {
  const steps = [100, 250, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000];
  return steps.find((s) => span / s <= 7) ?? 600_000;
}

/** The ticks inside the view. */
export function ticksIn(v: View): { step: number; ticks: number[] } {
  const step = tickStep(v.to - v.from);
  const ticks: number[] = [];
  for (let ms = Math.ceil(v.from / step) * step; ms <= v.to; ms += step) ticks.push(ms);
  return { step, ticks };
}
