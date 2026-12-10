"use client";

import { Player, type PlayerRef } from "@remotion/player";
import { AudioLines, Magnet, Play, Plus, Scissors, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLoadedFont } from "@/components/captions/caption-preview";
import { KaraokeLine, LyricsInSelection } from "@/components/karaoke-line";
import { MediaControls } from "@/components/media-controls";
import { Spinner } from "@/components/ui/spinner";
import { coverage, lyricLines } from "@/lib/karaoke";
import { SectionBar } from "@/components/section-bar";
import type { SongSection } from "@/lib/song-sections";
import { PlayerSurface } from "@/components/player-surface";
import { arrowStep, HANDLE_CLASS } from "@/components/range-handle";
import { useScrub, TimelineOverview, useWheelZoom, ZoomBar } from "@/components/timeline-zoom";
import { fitView, follow, type View } from "@/lib/timeline-view";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { UndoButtons, useUndoKeys } from "@/components/undo";
import { UnsavedBar, useLeaveGuard } from "@/components/unsaved";
import { useHistory } from "@/lib/use-history";
import { CheckField } from "@/components/captions/controls";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import type { CaptionFont, CaptionSettings } from "@/lib/caption-settings";
import {
  addPieceAt,
  footageAt,
  footageSpan,
  lyricRange,
  movePiece,
  PIECE_MIN_MS,
  pieceIndexAt,
  piecesForVideo,
  removePiece,
  slipPiece,
  snapTo,
  splitPiece,
  trimEnd,
  trimStart,
  type LyricPiece,
} from "@/lib/lyric-video";
import { cssVar, subscribeTheme } from "@/lib/theme";
import { type SongPeaks, useSongPeaks } from "@/lib/use-media-frames";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { useStable } from "@/lib/use-stable";
import { cn, formatMs } from "@/lib/utils";
import { CaptionVideo } from "@/remotion/caption-video";
import { FRAME } from "@/remotion/timeline";

// The lyric video's timeline (src/lib/lyric-video.ts): the footage laid on the song as pieces, the song's waveform and
// its lyric lines, with the preview above. Pieces move, trim, split and slip; lyric lines nudge (saved to the song).

export type LyricDraft = { pieces: LyricPiece[]; startMs: number; endMs: number };
type Word = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; isEmphasis: boolean };
type Line = { lineIndex: number; startMs: number; endMs: number; text: string };
type Selection = { kind: "piece"; index: number } | { kind: "line"; lineIndex: number } | null;

const FRAME_MS = 1000 / FRAME.fps;
/** The closest zoom: 5 s across the timeline. */
const MIN_SPAN = 5000;
/** Piece colours, in turn (soft shades that dark mode remaps). */
const PIECE_TINT = [
  "bg-sky-200 border-sky-700 text-sky-950",
  "bg-emerald-200 border-emerald-700 text-emerald-950",
  "bg-amber-200 border-amber-700 text-amber-950",
];
const tint = (i: number) => PIECE_TINT[i % PIECE_TINT.length];
const pieceEnd = (p: LyricPiece) => p.atMs + p.lengthMs;

export function LyricTimeline({
  source,
  song,
  style,
  font,
  draft,
  onDraft,
  onDirtyTiming,
}: {
  source: { id: string; name: string | null; footageMs: number };
  song: { id: string; title: string; durationMs: number };
  style: CaptionSettings;
  font: CaptionFont;
  draft: LyricDraft;
  onDraft: (d: LyricDraft) => void;
  /** Lyric timing changed here and isn't saved yet (the render uses the saved timing). */
  onDirtyTiming: (dirty: boolean) => void;
}) {
  const songMs = song.durationMs;
  const footageMs = source.footageMs;
  const { pieces, startMs, endMs } = draft;
  const [words, setWords, sections] = useSongWords(song.id);
  const [localWords, setLocalWords] = useState<Word[] | null>(null);
  const shownWords = localWords ?? words;
  const lines = useMemo(() => toLines(shownWords ?? []), [shownWords]);
  const lyric = useMemo(() => lyricLines(shownWords ?? []), [shownWords]);
  const dirtyTiming = localWords !== null;
  useEffect(() => onDirtyTiming(dirtyTiming), [dirtyTiming, onDirtyTiming]);
  const discardTiming = useCallback(() => setLocalWords(null), []);
  useLeaveGuard(dirtyTiming, "the lyric timing", discardTiming);
  const [savingTiming, setSavingTiming] = useState(false);
  const peaks = useSongPeaks(song.id, "song");
  const [selection, setSelection] = useState<Selection>(null);
  const [view, setView] = useState<View>({ from: 0, to: songMs });
  const [snap, setSnap] = useState(true);
  const [moveFollowing, setMoveFollowing] = useState(true);

  // ---------- Undo ----------
  const history = useHistory<LyricDraft>();
  const root = useRef<HTMLDivElement>(null);
  /** A finished change: remembered for Undo. */
  const commit = (next: LyricDraft, before: LyricDraft = draft) => {
    history.record(before);
    onDraft(next);
  };
  const setPieces = (next: LyricPiece[]) => commit({ ...draft, pieces: next });
  function undo() {
    history.undo(draft, onDraft);
    setSelection(null);
  }
  function redo() {
    history.redo(draft, onDraft);
    setSelection(null);
  }
  useUndoKeys(root, undo, redo);

  // ---------- The preview ----------
  const range = lyricRange(songMs, startMs, endMs);
  const durationMs = range.ok ? range.durationMs : Math.max(endMs - startMs, 1000);
  const playerRef = useRef<PlayerRef>(null);
  usePauseWhenHidden(playerRef);
  useLoadedFont(font);
  // The playhead follows the player every frame without redrawing the editor: the line, the time and the scrolling are
  // moved directly (placePlayhead). `stillFrame` (state) changes only when the player stops, seeks or enters another
  // piece, for the buttons that depend on where the playhead is.
  const frameNow = useRef(0);
  const [stillFrame, setStillFrame] = useState(0);
  const playheadLine = useRef<HTMLSpanElement>(null);
  const playheadTime = useRef<HTMLSpanElement>(null);
  const inputProps = useMemo(() => {
    const inRange = (shownWords ?? [])
      .filter((w) => w.startMs >= startMs && w.startMs < endMs)
      .map((w) => ({ text: w.text, lineIndex: w.lineIndex, isEmphasis: w.isEmphasis, startMs: w.startMs - startMs, endMs: Math.min(w.endMs, endMs) - startMs }));
    const clips = piecesForVideo(pieces, startMs, endMs).map((p) => ({
      src: `/api/clips/${source.id}/original`,
      fromMs: p.atMs,
      toMs: p.atMs + p.lengthMs,
      offsetMs: p.footageMs,
    }));
    return { words: inRange, style, font, audioSrc: `/api/songs/${song.id}/audio`, audioStartMs: startMs, background: "dark" as const, clips };
  }, [shownWords, pieces, startMs, endMs, source.id, song.id, style, font]);
  const durationInFrames = Math.max(Math.ceil((durationMs / 1000) * FRAME.fps), 30);
  const ready = shownWords !== null;
  /** A frame of the video, in song time. */
  const songMsAt = (f: number) => Math.min(startMs + (f / FRAME.fps) * 1000, endMs);
  /** Where the playhead is now (for actions; the render uses `playheadMs`, which can lag while playing). */
  const nowMs = () => songMsAt(frameNow.current);
  /** The playhead as of the last stop, seek or piece change. */
  const playheadMs = songMsAt(stillFrame);

  // ---------- Timeline geometry ----------
  const scroller = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, [ready]);
  // The whole song is laid out at the view's scale and slid left, so only the view shows (the same zoom as every
  // timeline: timeline-zoom.tsx).
  const span = Math.max(view.to - view.from, 1);
  const pxPerMs = Math.max(viewW, 1) / span;
  const contentW = songMs * pxPerMs;
  useWheelZoom(scroller, view, setView, songMs, MIN_SPAN, ready);
  const x = (ms: number) => ms * pxPerMs;
  const step = [1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * 1000 * pxPerMs >= 70) ?? 120;
  /** Move the playhead's line and time to where the player is, and keep it in view while playing. */
  const placePlayhead = useStable(() => {
    const ms = nowMs();
    const px = x(ms);
    if (playheadLine.current) playheadLine.current.style.left = `${px}px`;
    if (playheadTime.current) playheadTime.current.textContent = formatMs(ms);
    if (playerRef.current?.isPlaying()) {
      const next = follow(view, ms, songMs, MIN_SPAN);
      if (next !== view) setView(next);
    }
  });
  // Again after each redraw (zoom, a new start, the line drawn for the first time).
  useLayoutEffect(() => placePlayhead());
  const moveToFrame = useStable((f: number) => {
    frameNow.current = f;
    placePlayhead();
    const isPlaying = playerRef.current?.isPlaying() ?? false;
    if (!isPlaying || pieceIndexAt(pieces, songMsAt(f)) !== pieceIndexAt(pieces, playheadMs)) setStillFrame(f);
  });
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => moveToFrame(e.detail.frame);
    const onPause = () => setStillFrame(frameNow.current);
    p.addEventListener("frameupdate", onFrame);
    p.addEventListener("pause", onPause);
    return () => {
      p.removeEventListener("frameupdate", onFrame);
      p.removeEventListener("pause", onPause);
    };
  }, [ready, moveToFrame]);
  const seek = useCallback(
    (songAt: number) => {
      const t = Math.min(Math.max(songAt, startMs), endMs - FRAME_MS);
      const f = Math.round(((t - startMs) / 1000) * FRAME.fps);
      playerRef.current?.seekTo(f);
      moveToFrame(f);
    },
    [startMs, endMs, moveToFrame],
  );
  function playFrom(songAt: number) {
    seek(songAt);
    playerRef.current?.play();
  }

  /** Press and drag on the ruler or a track: the playhead (the red line) follows the pointer. */
  const msAtX = (clientX: number, el: HTMLElement) => (clientX - el.getBoundingClientRect().left) / pxPerMs;
  const scrub = useScrub(msAtX, seek);
  const scrubVideo = useScrub(msAtX, seek, () => {
    setSelection(null);
    return true;
  });
  const scrubLyrics = useScrub(msAtX, seek, (e) => e.target === e.currentTarget);

  // ---------- Dragging pieces ----------
  const drag = useRef<{ kind: "move" | "start" | "end"; index: number; x0: number; before: LyricDraft; moved: boolean } | null>(null);
  const snapTargets = useMemo(() => {
    const t = [startMs, endMs];
    for (const l of lines) t.push(l.startMs, l.endMs);
    return t;
  }, [startMs, endMs, lines]);
  const snapMs = (ms: number, others: number[]) => (snap ? snapTo(ms, [...snapTargets, nowMs(), ...others], 8 / pxPerMs) : ms);
  function startDrag(e: React.PointerEvent, index: number, kind: "move" | "start" | "end") {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, index, x0: e.clientX, before: draft, moved: false };
    setSelection({ kind: "piece", index });
  }
  /** For the selected piece's handles (drawn in a loop of their own). */
  const startEdgeDrag = useStable((e: React.PointerEvent, index: number, kind: "start" | "end") => startDrag(e, index, kind));
  // A mouse reports moves faster than the screen redraws: the latest is applied once per frame (and on release).
  const dragX = useRef<{ x: number; raf: number }>({ x: 0, raf: 0 });
  const lastDragged = useRef<LyricDraft | null>(null);
  function onDragMove(e: React.PointerEvent) {
    if (!drag.current) return;
    dragX.current.x = e.clientX;
    if (!dragX.current.raf)
      dragX.current.raf = requestAnimationFrame(() => {
        dragX.current.raf = 0;
        applyDrag(dragX.current.x);
      });
  }
  function applyDrag(clientX: number) {
    const d = drag.current;
    if (!d) return;
    const dx = clientX - d.x0;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    const dms = dx / pxPerMs;
    const orig = d.before.pieces;
    const p = orig[d.index];
    const edges = orig.filter((_, j) => j !== d.index).flatMap((o) => [o.atMs, pieceEnd(o)]);
    let next: LyricPiece[];
    if (d.kind === "move") {
      const at = p.atMs + dms;
      const snappedStart = snapMs(at, edges);
      const snappedEnd = snapMs(at + p.lengthMs, edges) - p.lengthMs;
      next = movePiece(orig, d.index, snappedStart !== at ? snappedStart : snappedEnd, songMs);
    } else if (d.kind === "start") next = trimStart(orig, d.index, snapMs(p.atMs + dms, edges), songMs);
    else next = trimEnd(orig, d.index, snapMs(pieceEnd(p) + dms, edges), songMs, footageMs);
    lastDragged.current = { ...d.before, pieces: next };
    onDraft(lastDragged.current);
  }
  function endDrag() {
    if (dragX.current.raf) {
      cancelAnimationFrame(dragX.current.raf);
      dragX.current.raf = 0;
      applyDrag(dragX.current.x);
    }
    const d = drag.current;
    drag.current = null;
    // `draft` here may be one frame old when the last move was applied just now: commit what the drag ended on.
    if (d?.moved) commit(lastDragged.current ?? draft, d.before);
    lastDragged.current = null;
  }

  // ---------- Actions ----------
  const sel = selection?.kind === "piece" ? pieces[selection.index] : null;
  const selIndex = selection?.kind === "piece" ? selection.index : -1;
  const atPlayhead = pieceIndexAt(pieces, playheadMs);
  function split() {
    const at = nowMs();
    const i = selIndex >= 0 && pieceIndexAt([pieces[selIndex]], at) === 0 ? selIndex : pieceIndexAt(pieces, at);
    if (i < 0) return;
    const next = splitPiece(pieces, i, Math.round(at));
    if (next === pieces) return toast({ title: "Too close to the piece's edge to split", variant: "info" });
    setPieces(next);
    setSelection({ kind: "piece", index: i + 1 });
  }
  function addAtPlayhead() {
    const added = addPieceAt(pieces, Math.round(nowMs()), songMs, footageMs);
    if (!added) return toast({ title: "No room for footage here", variant: "info" });
    setPieces(added.pieces);
    setSelection({ kind: "piece", index: added.index });
  }
  // ---------- Align by sound ----------
  const [aligning, setAligning] = useState(false);
  const [alignError, setAlignError] = useState<string | null>(null);
  /** Ask the server where the video's sound matches the song, and put the footage there (Undo brings the old pieces back). */
  async function align() {
    setAligning(true);
    setAlignError(null);
    const res = await fetch("/api/lyric-video/align", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId: source.id, songId: song.id }),
    }).catch(() => null);
    setAligning(false);
    const body = await res?.json().catch(() => null);
    if (!res?.ok || !body?.pieces?.length) return setAlignError(body?.error ?? "Couldn't line the video up by its sound.");
    setPieces(body.pieces);
    setSelection({ kind: "piece", index: 0 });
    const n = body.pieces.length;
    toast({
      title: "Lined up by sound",
      description: `The song starts ${formatMs(body.videoStartMs)} into the video, at ${formatMs(body.songStartMs)} of the song; ${formatMs(body.foundMs).split(".")[0]} of the video matched${n > 1 ? `, in ${n} pieces` : ""}. Undo puts the pieces back.`,
    });
  }

  function remove(i: number) {
    setPieces(removePiece(pieces, i));
    setSelection(null);
  }
  function slip(i: number, footageStart: number) {
    setPieces(slipPiece(pieces, i, footageStart, footageMs));
  }

  // ---------- Lyric timing ----------
  function nudgeLine(lineIndex: number, deltaMs: number) {
    const base = shownWords ?? [];
    const moved = base.map((w) =>
      w.lineIndex === lineIndex || (moveFollowing && w.lineIndex > lineIndex)
        ? { ...w, startMs: Math.max(0, w.startMs + deltaMs), endMs: Math.max(1, w.endMs + deltaMs) }
        : w,
    );
    setLocalWords(moved);
  }
  async function saveTiming() {
    if (!localWords || !words) return;
    const before = new Map(words.map((w) => [`${w.lineIndex}:${w.wordIndex}`, w]));
    const changed = localWords.filter((w) => {
      const b = before.get(`${w.lineIndex}:${w.wordIndex}`);
      return !b || b.startMs !== w.startMs || b.endMs !== w.endMs;
    });
    setSavingTiming(true);
    const res = await fetch(`/api/songs/${song.id}/timing`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ words: changed.map(({ lineIndex, wordIndex, startMs: s, endMs: e }) => ({ lineIndex, wordIndex, startMs: s, endMs: e })) }),
    });
    setSavingTiming(false);
    if (!res.ok) return toast({ title: (await res.json().catch(() => null))?.error ?? "Couldn't save the lyric timing.", variant: "error" });
    setWords(localWords);
    setLocalWords(null);
    toast({ title: "Lyric timing saved", description: `${changed.length} word${changed.length === 1 ? "" : "s"} moved. The song's other videos use it from their next render.` });
  }

  if (!ready) return <Skeleton className="h-[640px]" />;

  // What gets rendered: from the first piece of footage to the end of the last (the rest of the song is left out).
  const videoSpan = footageSpan(pieces);
  const videoRange = videoSpan ? lyricRange(songMs, videoSpan.startMs, videoSpan.endMs) : null;
  const gaps = videoSpan ? gapsIn(pieces, videoSpan.startMs, videoSpan.endMs) : [];
  const gapMs = gaps.reduce((s, g) => s + g.lengthMs, 0);
  const selLine = selection?.kind === "line" ? lines.find((l) => l.lineIndex === selection.lineIndex) : undefined;

  return (
    <div ref={root} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex flex-col items-center gap-2">
          <PlayerSurface target={playerRef} className="w-[270px] cursor-pointer overflow-hidden rounded-xl border bg-black shadow-sm">
            <Player
              ref={playerRef}
              component={CaptionVideo}
              inputProps={inputProps}
              durationInFrames={durationInFrames}
              compositionWidth={FRAME.width}
              compositionHeight={FRAME.height}
              fps={FRAME.fps}
              style={{ width: "100%", aspectRatio: "9 / 16" }}
              controls={false}
              clickToPlay={false}
              doubleClickToFullscreen={false}
              spaceKeyToPlayOrPause={false}
              acknowledgeRemotionLicense
            />
          </PlayerSurface>
          <MediaControls target={playerRef} durationMs={(durationInFrames / FRAME.fps) * 1000} timeline={false} className="w-[270px] text-sm">
            <span className="ml-1">
              <span ref={playheadTime} /> <span className="text-muted-foreground">in the song</span>
            </span>
          </MediaControls>
          <p className="max-w-[270px] text-center text-xs text-muted-foreground">The preview fills the frame; the render frames the footage as set in the Library.</p>
        </div>

        <div className="flex min-w-[300px] flex-[1_1_420px] flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
          {sel ? (
            <>
            <PiecePanel
              key={selIndex}
              index={selIndex}
              count={pieces.length}
              piece={sel}
              footageMs={footageMs}
              playheadIn={pieceIndexAt([sel], playheadMs) === 0}
              onSlip={(ms) => slip(selIndex, ms)}
              onSplit={split}
              onRemove={() => remove(selIndex)}
              onPlay={() => playFrom(sel.atMs)}
            />
            <LyricsInSelection lines={lyric} startMs={sel.atMs} endMs={pieceEnd(sel)} onLine={(l) => seek(l.startMs)} className="border-t pt-3" />
            </>
          ) : selLine ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-base font-semibold">Lyric line {selLine.lineIndex + 1}</h3>
                <span className="tabular-nums text-muted-foreground">
                  {formatMs(selLine.startMs)} – {formatMs(selLine.endMs)}
                </span>
              </div>
              <p className="rounded-md bg-secondary px-3 py-2">{selLine.text}</p>
              <p className="text-muted-foreground">
                Play it and watch the singer: nudge the line until the words land with the mouth.
                {footageAt(pieces, selLine.startMs) !== null && ` It shows over the footage at ${formatMs(footageAt(pieces, selLine.startMs))}.`}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {[-250, -50, 50, 250].map((d) => (
                  <Button key={d} size="sm" variant="outline" onClick={() => nudgeLine(selLine.lineIndex, d)}>
                    {d > 0 ? "+" : "−"} {Math.abs(d) / 1000} s
                  </Button>
                ))}
                <Button size="sm" variant="ghost" onClick={() => playFrom(selLine.startMs - 500)}>
                  <Play aria-hidden /> Play this line
                </Button>
              </div>
              <CheckField label="Move the lines after it too" checked={moveFollowing} onChange={setMoveFollowing} />
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <h3 className="text-base font-semibold">The video</h3>
              {videoSpan ? (
                <p>
                  Runs from <strong className="tabular-nums">{formatMs(videoSpan.startMs)}</strong> to <strong className="tabular-nums">{formatMs(videoSpan.endMs)}</strong> of the song:
                  from the first piece of footage to the end of the last. The shaded parts of the song aren&apos;t in the video.
                </p>
              ) : (
                <p className="text-red-800">Put some footage on the song: the video is the part of the song with footage.</p>
              )}
              {videoRange && !videoRange.ok && <p className="text-red-800">{videoRange.error}</p>}
              {videoRange?.ok && (
                <p className="text-muted-foreground">
                  {formatMs(videoRange.durationMs).split(".")[0]} long, {pieces.length} piece{pieces.length === 1 ? "" : "s"} of footage.
                  {gapMs > 0 && ` ${formatMs(gapMs).split(".")[0]} between pieces has no footage and shows the plain background.`}
                </p>
              )}
              <p className="text-muted-foreground">To make it shorter or longer, trim, remove or add pieces. Click a piece on the Video track to change it, or a line on the Lyrics track to fix its timing.</p>
            </div>
          )}
          {dirtyTiming && (
            <UnsavedBar onDiscard={() => setLocalWords(null)} onSave={saveTiming} saving={savingTiming} saveLabel="Save timing" className="mt-auto">
              Lyric timing changed: it&apos;s the song&apos;s, so saving changes its other videos too.
            </UnsavedBar>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <Toggle pressed={snap} onPressedChange={setSnap} title="Edges snap to lyric lines, the playhead and other pieces">
            <Magnet aria-hidden /> Snap
          </Toggle>
          <Button size="sm" variant="outline" onClick={split} disabled={atPlayhead < 0}>
            <Scissors aria-hidden /> Split at playhead
          </Button>
          <Button size="sm" variant="outline" onClick={addAtPlayhead} disabled={atPlayhead >= 0}>
            <Plus aria-hidden /> Footage at playhead
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={align}
            disabled={aligning}
            title="When the video's own sound is the song (a performance, the official video): put the footage where its sound matches the song"
          >
            {aligning ? <Spinner aria-hidden /> : <AudioLines aria-hidden />} {aligning ? "Listening…" : "Align by sound"}
          </Button>
          <UndoButtons canUndo={history.canUndo} canRedo={history.canRedo} onUndo={undo} onRedo={redo} />
        </div>

        {alignError && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{alignError}</p>}
        <FootageStrip pieces={pieces} footageMs={footageMs} selected={selIndex} onSelect={(i) => setSelection({ kind: "piece", index: i })} />

        <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-2">
          <div className="flex flex-col text-xs font-medium text-muted-foreground">
            <span className="h-6" />
            {sections.length > 0 && <span className="flex h-7 items-center">Sections</span>}
            <span className="flex h-14 items-center">Video</span>
            <span className="flex h-14 items-center">Song</span>
            <span className="flex h-9 items-center">Lyrics</span>
          </div>
          <div ref={scroller} className="overflow-hidden pb-1">
            <div
              className="relative select-none"
              style={{ width: contentW, transform: `translateX(${-view.from * pxPerMs}px)` }}
              onPointerMove={onDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              {/* Ruler: press and drag to move the playhead. */}
              <div className="relative h-6 cursor-pointer touch-none text-[11px] tabular-nums text-muted-foreground" {...scrub}>
                {Array.from({ length: Math.floor(songMs / 1000 / step) + 1 }, (_, i) => (
                  <span key={i} className="absolute top-0 border-l pl-1" style={{ left: x(i * step * 1000) }}>
                    {formatMs(i * step * 1000).split(".")[0]}
                  </span>
                ))}
              </div>
              {/* Sections: click one to move the playhead to its start. */}
              {sections.length > 0 && (
                <SectionBar sections={sections} durationMs={songMs} selected={sel ? { startMs: sel.atMs, endMs: pieceEnd(sel) } : null} onSection={(i) => seek(sections[i].startMs)} />
              )}
              {/* Video track */}
              <div
                className="relative h-14 touch-none border-y bg-secondary/40"
                {...scrubVideo}
              >
                {gaps.map((g) => (
                  <span
                    key={g.atMs}
                    className="absolute inset-y-1 flex items-center justify-center overflow-hidden rounded border border-dashed text-[11px] text-muted-foreground"
                    style={{ left: x(g.atMs), width: x(g.lengthMs) }}
                  >
                    {x(g.lengthMs) > 70 ? "Plain background" : ""}
                  </span>
                ))}
                {pieces.map((p, i) => (
                  <div
                    key={`${i}-${p.atMs}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Piece ${i + 1}: song ${formatMs(p.atMs)} to ${formatMs(pieceEnd(p))}, footage from ${formatMs(p.footageMs)}`}
                    aria-pressed={selIndex === i}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelection({ kind: "piece", index: i });
                        return;
                      }
                      // ← / → move the piece in the song (Shift: 1 s).
                      const d = arrowStep(e);
                      if (d === null) return;
                      setPieces(movePiece(pieces, i, p.atMs + d, songMs));
                      setSelection({ kind: "piece", index: i });
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => startDrag(e, i, "move")}
                    className={cn(
                      "absolute inset-y-1 flex cursor-grab flex-col justify-center overflow-hidden rounded-md border-2 px-2 active:cursor-grabbing",
                      tint(i),
                      selIndex === i && "ring-2 ring-primary ring-offset-1 ring-offset-background",
                    )}
                    style={{ left: x(p.atMs), width: Math.max(x(p.lengthMs), 6) }}
                  >
                    <span className="truncate text-xs font-semibold">Piece {i + 1}</span>
                    <span className="truncate text-[11px] tabular-nums opacity-80">footage {formatMs(p.footageMs).split(".")[0]}</span>
                    <span aria-hidden className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" onPointerDown={(e) => startDrag(e, i, "start")} />
                    <span aria-hidden className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" onPointerDown={(e) => startDrag(e, i, "end")} />
                  </div>
                ))}
                {/* The selected piece's handles: drag them, or focus one and use ← / → (Shift: 1 s) to trim. */}
                {sel &&
                  (["start", "end"] as const).map((edge) => {
                    const at = edge === "start" ? sel.atMs : pieceEnd(sel);
                    return (
                      <span
                        key={edge}
                        role="slider"
                        tabIndex={0}
                        aria-label={`${edge === "start" ? "Start" : "End"} of piece ${selIndex + 1}`}
                        aria-valuemin={0}
                        aria-valuemax={Math.round(songMs / 1000)}
                        aria-valuenow={Math.round(at / 1000)}
                        aria-valuetext={formatMs(at)}
                        className={HANDLE_CLASS}
                        style={{ left: x(at) }}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => startEdgeDrag(e, selIndex, edge)}
                        onKeyDown={(e) => {
                          const d = arrowStep(e);
                          if (d === null) return;
                          setPieces(edge === "start" ? trimStart(pieces, selIndex, sel.atMs + d, songMs) : trimEnd(pieces, selIndex, pieceEnd(sel) + d, songMs, footageMs));
                        }}
                      />
                    );
                  })}
              </div>
              {/* Song track */}
              <div className="relative h-14 cursor-pointer touch-none border-b" {...scrub}>
                <Waveform song={peaks} songMs={songMs} view={view} left={view.from * pxPerMs} width={viewW} height={56} />
              </div>
              {/* Lyrics track */}
              <div className="relative h-9 cursor-pointer touch-none" {...scrubLyrics}>
                {lines.map((l) => {
                  // Lines under the selected piece light up; a line the piece cuts off is dashed.
                  const under = sel ? coverage(l, sel.atMs, pieceEnd(sel)) : "out";
                  return (
                  <button
                    key={l.lineIndex}
                    type="button"
                    title={l.text}
                    aria-label={`Lyric line ${l.lineIndex + 1}: ${l.text}`}
                    aria-pressed={selection?.kind === "line" && selection.lineIndex === l.lineIndex}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelection({ kind: "line", lineIndex: l.lineIndex });
                      seek(l.startMs);
                    }}
                    className={cn(
                      "absolute inset-y-1 overflow-hidden rounded border bg-yellow-100 px-1 text-left text-[11px] whitespace-nowrap text-yellow-950",
                      selection?.kind === "line" && selection.lineIndex === l.lineIndex ? "border-foreground ring-1 ring-foreground" : "border-yellow-300",
                      under === "in" && "border-yellow-600 bg-yellow-300 font-semibold",
                      under === "partial" && "border-dashed border-yellow-600 bg-yellow-200",
                    )}
                    style={{ left: x(l.startMs), width: Math.max(x(l.endMs - l.startMs), 4) }}
                  >
                    {l.text}
                  </button>
                  );
                })}
              </div>
              {/* Before the first piece and after the last: not in the video, shaded. */}
              <span className="pointer-events-none absolute top-6 bottom-0 left-0 bg-background/70" style={{ width: x(videoSpan?.startMs ?? songMs) }} />
              {videoSpan && <span className="pointer-events-none absolute top-6 right-0 bottom-0 bg-background/70" style={{ left: x(videoSpan.endMs) }} />}
              <span ref={playheadLine} className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-px bg-destructive" />
            </div>
          </div>
        </div>
        <TimelineOverview
          view={view}
          onView={setView}
          lengthMs={songMs}
          minSpan={MIN_SPAN}
          marks={pieces.map((p) => ({ startMs: p.atMs, endMs: pieceEnd(p) }))}
          playheadMs={playheadMs}
          className="ml-[72px]"
        />
        <ZoomBar
          view={view}
          onView={setView}
          lengthMs={songMs}
          minSpan={MIN_SPAN}
          aroundMs={playheadMs}
          fit={
            sel
              ? { label: "Fit piece", view: fitView({ startMs: sel.atMs, endMs: pieceEnd(sel) }, songMs, MIN_SPAN, 10_000) }
              : videoSpan
                ? { label: "Fit video", view: fitView(videoSpan, songMs, MIN_SPAN, 10_000) }
                : null
          }
        />
        <KaraokeLine lines={lyric} target={playerRef} offsetMs={startMs} durationMs={durationMs} className="border-t pt-3" />
        <p className="text-xs text-muted-foreground">
          Drag a piece to move it in the song, its edges to trim it (or focus it and use ← / →, Shift for 1 s). Press and drag on the ruler or a track to move the playhead. The video runs from the first piece to the last; the shaded ends are left out.
        </p>
      </div>
    </div>
  );
}

/** The selected piece: which footage it plays (slip), split, remove. */
function PiecePanel({
  index,
  count,
  piece,
  footageMs,
  playheadIn,
  onSlip,
  onSplit,
  onRemove,
  onPlay,
}: {
  index: number;
  count: number;
  piece: LyricPiece;
  footageMs: number;
  playheadIn: boolean;
  onSlip: (footageStartMs: number) => void;
  onSplit: () => void;
  onRemove: () => void;
  onPlay: () => void;
}) {
  const maxStart = Math.max(footageMs - piece.lengthMs, 0);
  const pct = (ms: number) => `${(ms / footageMs) * 100}%`;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">
          Piece {index + 1} of {count}
        </h3>
        <span className="tabular-nums text-muted-foreground">
          song {formatMs(piece.atMs)} – {formatMs(piece.atMs + piece.lengthMs)} · {(piece.lengthMs / 1000).toFixed(1)} s
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold">Which footage plays here (slide it; the piece stays where it is in the song)</span>
        <div className="relative h-8 rounded-md bg-secondary">
          <span className={cn("absolute inset-y-0 rounded-md border-2", tint(index))} style={{ left: pct(piece.footageMs), width: pct(piece.lengthMs) }} />
        </div>
        <input
          type="range"
          aria-label="Where in the footage this piece starts"
          min={0}
          max={maxStart}
          step={FRAME_MS}
          value={piece.footageMs}
          disabled={maxStart === 0}
          onChange={(e) => onSlip(Number(e.target.value))}
          className="w-full accent-primary"
        />
        <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
          <span>0:00</span>
          <span>
            plays {formatMs(piece.footageMs)} – {formatMs(piece.footageMs + piece.lengthMs)} of the footage
          </span>
          <span>{formatMs(footageMs).split(".")[0]}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">In time with the singing:</span>
        {[
          [-1000, "− 1 s"],
          [-FRAME_MS, "− 1 frame"],
          [FRAME_MS, "+ 1 frame"],
          [1000, "+ 1 s"],
        ].map(([d, label]) => (
          <Button key={label} size="sm" variant="outline" onClick={() => onSlip(piece.footageMs + Number(d))}>
            {label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={onPlay}>
          <Play aria-hidden /> Play this piece
        </Button>
        <Button size="sm" variant="outline" onClick={onSplit} disabled={!playheadIn} title={playheadIn ? undefined : "Move the playhead into this piece first"}>
          <Scissors aria-hidden /> Split at playhead
        </Button>
        <Button size="sm" variant="ghost" onClick={onRemove}>
          <Trash2 aria-hidden /> Remove piece
        </Button>
      </div>
      {piece.lengthMs < PIECE_MIN_MS * 2 && <p className="text-xs text-muted-foreground">This piece is too short to split.</p>}
    </div>
  );
}

/** The whole footage, with the stretches the pieces use. */
function FootageStrip({ pieces, footageMs, selected, onSelect }: { pieces: LyricPiece[]; footageMs: number; selected: number; onSelect: (i: number) => void }) {
  const pct = (ms: number) => `${(ms / footageMs) * 100}%`;
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-2">
      <span className="text-xs font-medium text-muted-foreground">Footage</span>
      <div className="relative h-7 rounded-md border border-dashed bg-secondary/40" title={`The whole footage, ${formatMs(footageMs).split(".")[0]}`}>
        {pieces.map((p, i) => (
          <button
            key={`${i}-${p.footageMs}`}
            type="button"
            aria-label={`Piece ${i + 1} uses the footage from ${formatMs(p.footageMs)}`}
            onClick={() => onSelect(i)}
            className={cn("absolute inset-y-0 overflow-hidden rounded border-2 text-[11px] font-semibold", tint(i), selected === i && "ring-2 ring-foreground")}
            style={{ left: pct(p.footageMs), width: pct(p.lengthMs), opacity: selected === -1 || selected === i ? 1 : 0.7 }}
          >
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The song's loudness (from the server, useSongPeaks), drawn for the timeline's width. */
function Waveform({
  song,
  songMs,
  view,
  left,
  width,
  height,
}: {
  song: SongPeaks | null | "missing";
  songMs: number;
  /** Only the part in view is drawn (a whole song zoomed in would be too wide for a canvas), at `left`. */
  view: View;
  left: number;
  width: number;
  height: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [theme, setTheme] = useState(0);
  useEffect(() => subscribeTheme(() => setTheme((n) => n + 1)), []);
  const peaks = song && song !== "missing" ? song.peaks : null;
  useEffect(() => {
    const c = canvas.current;
    if (!c || !peaks || width < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.min(Math.round(width * dpr), 32_000);
    c.width = w;
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = cssVar("--muted-foreground") || "#71717a";
    const mid = c.height / 2;
    const first = (view.from / songMs) * peaks.length;
    const perPx = (((view.to - view.from) / songMs) * peaks.length) / w;
    for (let px = 0; px < w; px++) {
      let m = 0;
      const from = Math.floor(first + px * perPx);
      const to = Math.max(Math.floor(first + (px + 1) * perPx), from + 1);
      for (let i = from; i < to && i < peaks.length; i++) m = Math.max(m, peaks[i]);
      const h = Math.max(m * mid * 0.95, 0.5);
      ctx.fillRect(px, mid - h, 1, h * 2);
    }
  }, [peaks, width, height, theme, view.from, view.to, songMs]);
  if (song === "missing") return <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">The song&apos;s waveform isn&apos;t available.</span>;
  if (!peaks) return <Skeleton className="absolute inset-1 rounded-sm" />;
  return <canvas ref={canvas} className="pointer-events-none absolute top-0" style={{ left, width, height }} aria-hidden />;
}

/** The song's timed words (editable here: lines can be nudged) and its sections. */
function useSongWords(songId: string) {
  const [words, setWords] = useState<Word[] | null>(null);
  const [sections, setSections] = useState<SongSection[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/songs/${songId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { words?: Word[]; sections?: SongSection[] } | null) => {
        if (cancelled) return;
        setWords(s?.words ?? []);
        setSections(s?.sections ?? []);
      })
      .catch(() => !cancelled && setWords([]));
    return () => {
      cancelled = true;
    };
  }, [songId]);
  return [words, setWords, sections] as const;
}

function toLines(words: Word[]): Line[] {
  const map = new Map<number, Word[]>();
  for (const w of words) map.set(w.lineIndex, [...(map.get(w.lineIndex) ?? []), w]);
  return [...map].map(([lineIndex, ws]) => ({
    lineIndex,
    startMs: Math.min(...ws.map((w) => w.startMs)),
    endMs: Math.max(...ws.map((w) => w.endMs)),
    text: ws
      .sort((a, b) => a.wordIndex - b.wordIndex)
      .map((w) => w.text)
      .join(" "),
  }));
}

/** The stretches inside [startMs, endMs) with no footage. */
function gapsIn(pieces: LyricPiece[], startMs: number, endMs: number): { atMs: number; lengthMs: number }[] {
  const out: { atMs: number; lengthMs: number }[] = [];
  let at = startMs;
  for (const p of [...pieces].sort((a, b) => a.atMs - b.atMs)) {
    if (p.atMs > at && p.atMs > startMs) out.push({ atMs: at, lengthMs: Math.min(p.atMs, endMs) - at });
    at = Math.max(at, pieceEnd(p));
    if (at >= endMs) break;
  }
  if (at < endMs) out.push({ atMs: at, lengthMs: endMs - at });
  return out.filter((g) => g.lengthMs >= 100);
}
