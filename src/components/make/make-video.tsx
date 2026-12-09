"use client";

import { AlertTriangle, ArrowLeft, ArrowRight, Check, Clapperboard, Layers, Pencil, Save, Shuffle, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CaptionPreview, songPreview, useLoadedFont } from "@/components/captions/caption-preview";
import { Segmented } from "@/components/captions/controls";
import { findOverlaps } from "@/components/captions/measure";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { withDefaults, type CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { PLATFORMS } from "@/lib/platforms";
import { renderBlocker } from "@/lib/render-ready";
import { cn, formatMs } from "@/lib/utils";
import { sampleWords } from "@/remotion/timeline";
import type { ClipCut, Pacing } from "@/lib/cut-plan";
import { BATCH_SIZES, type BatchSize } from "@/lib/batch";
import { WaveformCutter, type LineMark, type Range } from "./waveform-cutter";
import { StepPill } from "./step-pill";
import { KaraokeLine, LyricsInSelection } from "@/components/karaoke-line";
import { lyricLines } from "@/lib/karaoke";
import type { SongSection } from "@/lib/song-sections";
import { refreshStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { StyleThumbnail } from "@/components/captions/style-thumbnail";

type SongWord = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; isEmphasis: boolean };
type Part = { id: string; name: string; startMs: number; endMs: number };
type Song = {
  id: string;
  title: string;
  durationMs: number | null;
  analysisStatus: string;
  lastBuild: {
    partId?: string;
    partIds?: string[];
    mode?: "single" | "batch";
    singleMode?: "auto" | "step";
    batchSize?: BatchSize;
    captionStyleIds?: string[];
    moodIds?: string[];
    pacing?: Pacing;
  } | null;
  words: SongWord[];
  beats: { downbeatsMs: number[] } | null;
  parts: Part[];
  sections: SongSection[];
};
type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };
type Recipe = { id: string; name: string; moodIds: string[]; captionStyleIds: string[]; pacing: Pacing; mode: "single" | "batch"; batchSize: number };

const short = (ms: number) => formatMs(ms).split(".")[0];

/** Load a caption font before measuring text with it. */
async function loadFont(font: { family: string; url: string | null }) {
  if (!font.url) return;
  try {
    const face = await new FontFace(font.family, `url(${font.url})`, { weight: "100 900" }).load();
    document.fonts.add(face);
  } catch {
    /* measured with the fallback font */
  }
}
type Step = "cut" | "style" | "look" | "preview";
export const MAKE_STEP_LABELS: Record<Step, string> = { cut: "Part", style: "Captions", look: "Clips", preview: "Preview" };

const MIN_MS = 3_000;
const MAX_MS = 180_000;

function toLines(words: SongWord[]): LineMark[] {
  const map = new Map<number, SongWord[]>();
  for (const w of words) map.set(w.lineIndex, [...(map.get(w.lineIndex) ?? []), w]);
  return [...map.values()].map((ws) => ({
    startMs: Math.min(...ws.map((w) => w.startMs)),
    endMs: Math.max(...ws.map((w) => w.endMs)),
    text: ws.map((w) => w.text).join(" "),
  }));
}

/** First guess at a part: from the first sung line to the line end closest to 30 seconds later. */
function defaultRange(lines: LineMark[], durationMs: number): Range {
  if (!lines.length) return { startMs: 0, endMs: Math.min(30_000, durationMs) };
  const startMs = Math.max(lines[0].startMs - 120, 0);
  const ends = lines.map((l) => l.endMs + 120).filter((e) => e - startMs >= 8_000 && e - startMs <= MAX_MS);
  const endMs = ends.length
    ? ends.reduce((b, e) => (Math.abs(e - startMs - 30_000) < Math.abs(b - startMs - 30_000) ? e : b))
    : Math.min(startMs + 30_000, durationMs);
  return { startMs, endMs };
}

export function MakeVideo({ songId }: { songId: string }) {
  const router = useRouter();
  const [song, setSong] = useState<Song | null>(null);
  const [styles, setStyles] = useState<Style[]>([]);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [range, setRange] = useState<Range | null>(null);
  // The saved part shown on the waveform, and the saved parts the videos use (none: the yellow area).
  const [partId, setPartId] = useState<string | null>(null);
  const [partIds, setPartIds] = useState<string[]>([]);
  const [partName, setPartName] = useState("");
  // Editing a saved part: its new name and times (null when not editing).
  const [editPart, setEditPart] = useState<{ id: string; name: string; startMs: number; endMs: number } | null>(null);
  const [partError, setPartError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("cut");
  const [mode, setMode] = useState<"single" | "batch">("single");
  const [singleMode, setSingleMode] = useState<"auto" | "step">("auto");
  const [batchSize, setBatchSize] = useState<BatchSize>(10);
  const [pacing, setPacing] = useState<Pacing>("smart");
  // The caption styles picked, in the order picked: a batch shares them out between its videos, a single video uses
  // the first.
  const [styleIds, setStyleIds] = useState<string[]>([]);
  const styleId = styleIds[0] ?? null;
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipeId, setRecipeId] = useState("");
  const [recipeName, setRecipeName] = useState<string | null>(null); // non-null while naming a new recipe
  const [moods, setMoods] = useState<{ id: string; name: string; clips: number }[]>([]);
  const [moodIds, setMoodIds] = useState<string[]>([]);
  const [plan, setPlan] = useState<{ cuts: ClipCut[]; poolSize: number; shots: number; onBeat: boolean } | null>(null);
  const [shuffle, setShuffle] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      const [so, st, fo] = await Promise.all([fetch(`/api/songs/${songId}`), fetch("/api/caption-styles"), fetch("/api/fonts")]);
      if (!so.ok) return setMessage("This song doesn't exist any more.");
      const s: Song = await so.json();
      const styleRows: Style[] = st.ok ? await st.json() : [];
      setSong(s);
      setParts(s.parts);
      setStyles(styleRows.map((r) => ({ ...r, settings: withDefaults(r.settings) })));
      if (fo.ok) setFonts(await fo.json());
      // Start from the song's last build where we can.
      const last = s.lastBuild ?? {};
      const lastPart = s.parts.find((p) => p.id === last.partId);
      setRange(lastPart ? { startMs: lastPart.startMs, endMs: lastPart.endMs } : defaultRange(toLines(s.words), s.durationMs ?? 30_000));
      setPartId(lastPart?.id ?? null);
      const lastParts = (last.partIds ?? (lastPart ? [lastPart.id] : [])).filter((pid) => s.parts.some((p) => p.id === pid));
      setPartIds(lastParts);
      if (last.singleMode) setSingleMode(last.singleMode);
      if (last.mode) setMode(last.mode);
      if (last.batchSize) setBatchSize(last.batchSize);
      if (last.pacing) setPacing(last.pacing);
      const re = await fetch("/api/recipes");
      if (re.ok) setRecipes(await re.json());
      const mo = await fetch("/api/moods");
      const moodRows: { id: string; name: string; clips: number }[] = mo.ok ? await mo.json() : [];
      setMoods(moodRows);
      setMoodIds((last.moodIds ?? []).filter((id) => moodRows.some((m) => m.id === id)));
      const lastStyles = styleRows.filter((r) => last.captionStyleIds?.includes(r.id)).map((r) => r.id);
      setStyleIds(lastStyles.length ? lastStyles : styleRows.slice(0, 1).map((r) => r.id));
    }, 0);
    return () => clearTimeout(t);
  }, [songId]);

  const lines = useMemo(() => toLines(song?.words ?? []), [song]);
  const lyric = useMemo(() => lyricLines(song?.words ?? []), [song]);
  // The part's audio (inside the waveform), followed by the karaoke line.
  const cutterAudio = useRef<HTMLMediaElement | null>(null);
  const style = styles.find((s) => s.id === styleId) ?? null;
  const fontOf = (s: Style | null) => fonts.find((f) => f.id === s?.fontId) ?? FALLBACK_FONT;
  const font = fontOf(style);
  const fontReady = useLoadedFont(font);
  // Plan the shots whenever the part, the moods or the shuffle change; preview and render use this plan.
  useEffect(() => {
    if (!song || !range) return;
    let stop = false;
    const t = setTimeout(async () => {
      const res = await fetch("/api/builds/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ songId: song.id, ...range, moodIds, pacing }),
      });
      if (res.ok && !stop) setPlan(await res.json());
    }, 250);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [song, range, moodIds, shuffle, pacing]);

  const source = useMemo(() => {
    if (!song || !range) return null;
    const base = songPreview(song.id, song.words, range);
    if (!base) return null;
    const clips = (plan?.cuts ?? []).map((c) => ({ src: `/api/clips/${c.clipId}/file`, fromMs: c.fromMs, toMs: c.toMs, offsetMs: c.clipOffsetMs }));
    return { ...base, clips };
  }, [song, range, plan]);
  const warnings = useMemo(() => {
    if (!style || !source || !fontReady) return [];
    return findOverlaps(source.words, style.settings, font).map((w) => `${PLATFORMS[w.platform].name}: "${w.text}" is under the ${w.zone}.`);
  }, [style, source, font, fontReady]);
  const sample = useMemo(() => sampleWords(), []);

  if (!song || !range) return <p className="text-sm text-muted-foreground">{message ?? "Loading the song…"}</p>;
  if (song.analysisStatus !== "ready") {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-3">
        <p>Analyse &ldquo;{song.title}&rdquo; before making a video from it.</p>
        <Link href={`/songs/${song.id}`} className="text-sm underline">
          Back to the song
        </Link>
      </div>
    );
  }

  // What the videos use: the ticked saved parts (in song order), or the yellow area.
  const chosen = parts.filter((p) => partIds.includes(p.id));
  const useParts = chosen.length > 0;
  const multiPart = chosen.length > 1;
  const effectiveMode = multiPart ? "batch" : mode;
  const length = useParts ? Math.round(chosen.reduce((n, p) => n + p.endMs - p.startMs, 0) / chosen.length) : range.endMs - range.startMs;
  const rangeLength = range.endMs - range.startMs;
  const lengthError = useParts
    ? null
    : rangeLength < MIN_MS
      ? "Make the part at least 3 seconds long."
      : rangeLength > MAX_MS
        ? "Keep the part under 3 minutes."
        : null;
  const steps: Step[] = effectiveMode === "single" && singleMode === "step" ? ["cut", "style", "look", "preview"] : ["cut", "style", "look"];
  const labels = MAKE_STEP_LABELS;

  /** A new yellow area (dragged, or a section clicked). Moving away from a saved part makes a new, unsaved part: untick it. */
  function pickRange(r: Range) {
    setRange(r);
    const p = parts.find((x) => x.id === partId);
    if (p && (p.startMs !== r.startMs || p.endMs !== r.endMs)) {
      setPartId(null);
      setPartIds((ids) => ids.filter((x) => x !== p.id));
    }
  }

  async function savePart() {
    if (!range || !partName.trim()) return;
    const res = await fetch(`/api/songs/${songId}/parts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: partName.trim(), ...range }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setPartError(data?.error ?? "Could not save the part.");
    setPartError(null);
    setParts((p) => [...p, data].sort((a, b) => a.startMs - b.startMs));
    setPartId(data.id);
    setPartIds((ids) => [...ids, data.id]);
    setPartName("");
  }

  async function deletePart(id: string) {
    await fetch(`/api/parts/${id}`, { method: "DELETE" });
    setParts((p) => p.filter((x) => x.id !== id));
    if (partId === id) setPartId(null);
    setPartIds((ids) => ids.filter((x) => x !== id));
  }

  async function saveEditedPart() {
    if (!editPart) return;
    const res = await fetch(`/api/parts/${editPart.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editPart.name.trim(), startMs: editPart.startMs, endMs: editPart.endMs }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setPartError(data?.error ?? "Could not save the part.");
    setPartError(null);
    setParts((list) => list.map((x) => (x.id === data.id ? data : x)).sort((a, b) => a.startMs - b.startMs));
    // Show the part where it now is.
    setRange({ startMs: data.startMs, endMs: data.endMs });
    setPartId(data.id);
    setEditPart(null);
  }

  /** Tick or untick a saved part; ticking also shows it on the waveform. */
  function togglePart(p: Part) {
    if (partIds.includes(p.id)) {
      setPartIds(partIds.filter((x) => x !== p.id));
      return;
    }
    setPartIds([...partIds, p.id]);
    setRange({ startMs: p.startMs, endMs: p.endMs });
    setPartId(p.id);
  }

  async function render() {
    if (!range) return;
    if (mode === "single" ? !styleId : !styleIds.length) return;
    setBusy(true);
    setMessage(null);
    let body: Record<string, unknown>;
    const useList = useParts ? chosen.map((p) => ({ partId: p.id, startMs: p.startMs, endMs: p.endMs })) : [{ partId, ...range }];
    if (effectiveMode === "single") {
      const one = useList[0];
      // The plan and warnings were made for the waveform's part; send them only if that's the one used.
      const same = one.startMs === range.startMs && one.endMs === range.endMs;
      body = {
        mode: "single",
        songId,
        ...one,
        singleMode,
        captionStyleId: styleId,
        overlayWarnings: same ? warnings : [],
        moodIds,
        pacing,
        cuts: same ? (plan?.cuts ?? []) : [],
      };
    } else {
      // Check every part with every chosen style against the app buttons (each style needs its font loaded).
      const byKey: Record<string, string[]> = {};
      for (const sid of styleIds) {
        const st = styles.find((x) => x.id === sid);
        if (!st || !song) continue;
        await loadFont(fontOf(st));
        useList.forEach((p, i) => {
          const words = songPreview(song.id, song.words, p)?.words ?? [];
          byKey[`${i}:${sid}`] = findOverlaps(words, st.settings, fontOf(st)).map((w) => `${PLATFORMS[w.platform].name}: "${w.text}" is under the ${w.zone}.`);
        });
      }
      body = { mode: "batch", songId, ...useList[0], parts: useList, batchSize, captionStyleIds: styleIds, overlayWarnings: byKey, moodIds, pacing };
    }
    const res = await fetch("/api/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setBusy(false);
      return setMessage(data?.error ?? "Could not start the render.");
    }
    toast({
      title: effectiveMode === "batch" ? (body.batchSize ? `Rendering ${body.batchSize} videos` : "Rendering the batch") : "Rendering your video",
      description: "You can leave this page: you'll get a message when it's ready.",
      variant: "info",
    });
    refreshStatus();
    router.push(effectiveMode === "batch" ? `/batches/${data.buildId}` : `/videos/${data.videoId}`);
  }

  function applyRecipe(id: string) {
    setRecipeId(id);
    const r = recipes.find((x) => x.id === id);
    if (!r) return;
    setMode(r.mode);
    setPacing(r.pacing);
    if ((BATCH_SIZES as readonly number[]).includes(r.batchSize)) setBatchSize(r.batchSize as BatchSize);
    setMoodIds(r.moodIds.filter((m) => moods.some((x) => x.id === m)));
    const known = r.captionStyleIds.filter((sid) => styles.some((x) => x.id === sid));
    if (known.length) {
      setStyleIds(known);
    }
  }

  async function saveRecipe() {
    const name = recipeName?.trim();
    if (!name) return;
    const res = await fetch("/api/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, moodIds, captionStyleIds: styleIds, pacing, mode, batchSize }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setMessage(data?.error ?? "Could not save the recipe.");
    setRecipes((list) => [...list.filter((x) => x.id !== data.id), data].sort((a, b) => a.name.localeCompare(b.name)));
    setRecipeId(data.id);
    setRecipeName(null);
    toast({ title: `Recipe "${data.name}" saved` });
  }

  const index = steps.indexOf(step);
  const isLast = index === steps.length - 1;

  const blocker = renderBlocker({
    moodCount: moodIds.length,
    styleCount: effectiveMode === "single" ? (styleId ? 1 : 0) : styleIds.length,
    lengthError,
    batch: effectiveMode === "batch",
  });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <Link href="/videos" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Videos
      </Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Generate clips</h1>
        <ol className="mt-3 flex flex-wrap gap-2 text-sm" aria-label="Steps">
          {/* Step 1, the song, was picked on /make: its pill goes back there to pick another. */}
          <StepPill n={1} label={song.title} state="done" href="/make" />
          {steps.map((s, i) => (
            <StepPill key={s} n={i + 2} label={labels[s]} state={s === step ? "current" : i < index ? "done" : "later"} />
          ))}
        </ol>
      </div>
      {message && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{message}</p>}

      {step === "cut" && (
        <Card>
          <CardContent className="flex flex-col gap-5 pt-5">
            <p className="text-sm text-muted-foreground">
              Click a section above the waveform to use it (Shift-click to add the next ones), or drag the edges of the yellow area. The video is exactly as long as the part. Edges snap to lyric lines and downbeats.
            </p>
            <WaveformCutter
              audioUrl={`/api/songs/${song.id}/audio`}
              value={range}
              onChange={pickRange}
              lines={lines}
              downbeats={song.beats?.downbeatsMs ?? []}
              onMedia={(m) => (cutterAudio.current = m)}
              sections={song.sections}
              onSection={(i, extend) => {
                const sec = song.sections[i];
                pickRange(extend ? { startMs: Math.min(range.startMs, sec.startMs), endMs: Math.max(range.endMs, sec.endMs) } : { startMs: sec.startMs, endMs: sec.endMs });
              }}
            />
            <KaraokeLine lines={lyric} target={cutterAudio} className="rounded-md bg-secondary/50 px-3 py-2" />
            <LyricsInSelection
              lines={lyric}
              startMs={range.startMs}
              endMs={range.endMs}
              onLine={(l) => {
                const a = cutterAudio.current;
                if (a) a.currentTime = Math.max(l.startMs - 200, 0) / 1000;
              }}
            />
            {lengthError && <p className="text-sm text-red-700">{lengthError}</p>}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">Saved parts</span>
                <span className="text-sm text-muted-foreground">
                  {useParts
                    ? `Videos use ${chosen.length === 1 ? "this part" : `these ${chosen.length} parts`}. Tick more for a batch over several parts.`
                    : "Videos use the yellow area. Tick saved parts to use them instead; with several, a batch takes them in turn."}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Saved parts">
                {parts.map((p) => {
                  const on = partIds.includes(p.id);
                  return (
                    <span
                      key={p.id}
                      className={cn(
                        "inline-flex items-center rounded-full border text-sm",
                        on && "border-primary bg-primary text-primary-foreground",
                        !on && p.id === partId && "border-primary",
                      )}
                    >
                      <button type="button" aria-pressed={on} className="inline-flex items-center gap-1.5 py-1.5 pl-3 pr-1" onClick={() => togglePart(p)}>
                        {on && <Check className="size-3.5" aria-hidden />}
                        {p.name}{" "}
                        <span className={cn("tabular-nums", on ? "opacity-70" : "text-muted-foreground")}>
                          · {short(p.startMs)}–{short(p.endMs)}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Edit part ${p.name}`}
                        title="Rename or move"
                        onClick={() => {
                          setPartError(null);
                          setEditPart({ id: p.id, name: p.name, startMs: p.startMs, endMs: p.endMs });
                        }}
                        className={cn("rounded-full p-1.5", on ? "opacity-70 hover:opacity-100" : "text-muted-foreground hover:text-foreground")}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete part ${p.name}`}
                        onClick={() => deletePart(p.id)}
                        className={cn("rounded-full p-1.5", on ? "opacity-70 hover:opacity-100" : "text-muted-foreground hover:text-foreground")}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </span>
                  );
                })}
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    savePart();
                  }}
                >
                  <label htmlFor="part-name" className="sr-only">
                    Part name
                  </label>
                  <Input
                    id="part-name"
                    value={partName}
                    onChange={(e) => setPartName(e.target.value)}
                    placeholder="Name this part, e.g. Chorus 1"
                    maxLength={60}
                    className="h-9 w-56"
                  />
                  <Button type="submit" variant="outline" disabled={!partName.trim() || Boolean(lengthError)}>
                    <Save aria-hidden /> Save part
                  </Button>
                </form>
              </div>
              {partError && <p className="text-sm text-red-700">{partError}</p>}
              {editPart && (
                <form
                  className="flex flex-wrap items-end gap-3 rounded-md border bg-secondary/40 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveEditedPart();
                  }}
                  onKeyDown={(e) => e.key === "Escape" && setEditPart(null)}
                >
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">Name</span>
                    <Input
                      autoFocus
                      value={editPart.name}
                      maxLength={60}
                      onChange={(e) => setEditPart({ ...editPart, name: e.target.value })}
                      className="h-9 w-56"
                    />
                  </label>
                  <div className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">Times</span>
                    <span className="flex h-9 items-center tabular-nums">
                      {formatMs(editPart.startMs)} – {formatMs(editPart.endMs)}
                    </span>
                  </div>
                  {(Math.abs(editPart.startMs - range.startMs) > 5 || Math.abs(editPart.endMs - range.endMs) > 5) && !lengthError && (
                    <Button type="button" variant="outline" onClick={() => setEditPart({ ...editPart, startMs: range.startMs, endMs: range.endMs })}>
                      Set to the yellow area ({formatMs(range.startMs)} – {formatMs(range.endMs)})
                    </Button>
                  )}
                  <div className="ml-auto flex gap-2">
                    <Button type="button" variant="ghost" onClick={() => setEditPart(null)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={!editPart.name.trim()}>
                      Save part
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {step === "style" && (
        <div className="flex flex-col gap-3 animate-rise-in">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Caption styles</h2>
            <span className="text-sm text-muted-foreground">
              {styleIds.length > 1
                ? `${styleIds.length} picked: a batch shares them out; a single video uses "${style?.name}", the first`
                : styleIds.length
                  ? "Pick more to mix them in a batch"
                  : "Pick one or more"}
            </span>
          </div>
          {styles.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No caption styles yet.{" "}
              <Link href="/captions" className="underline">
                Make one first.
              </Link>
            </p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
              {styles.map((s) => {
                const order = styleIds.indexOf(s.id);
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      aria-pressed={order >= 0}
                      onClick={() => setStyleIds(order >= 0 ? styleIds.filter((x) => x !== s.id) : [...styleIds, s.id])}
                      className={cn("relative flex w-full flex-col gap-1.5 rounded-lg p-1 text-left", order >= 0 ? "ring-2 ring-primary" : "hover:bg-secondary")}
                    >
                      {order >= 0 && (
                        <span className="absolute right-2 top-2 z-10 grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums">
                          {styleIds.length > 1 ? order + 1 : <Check className="size-4" aria-hidden />}
                        </span>
                      )}
                      <div className="overflow-hidden rounded-md bg-black">
                        <StyleThumbnail words={sample} style={s.settings} font={fontOf(s)} />
                      </div>
                      <span className="px-1 text-sm font-medium">{s.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {step === "look" && (
        <div className="flex flex-col gap-5">
          {/* Recipes: saved choices for this screen. */}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-56 flex-col gap-1 text-sm">
              <span className="font-medium">Recipe</span>
              <select value={recipeId} onChange={(e) => applyRecipe(e.target.value)} className="h-9 rounded-md border bg-card px-2" disabled={!recipes.length}>
                <option value="">{recipes.length ? "Choose a recipe…" : "No recipes yet"}</option>
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            {recipeName === null ? (
              <Button variant="outline" onClick={() => setRecipeName(recipes.find((r) => r.id === recipeId)?.name ?? "")}>
                <Save aria-hidden /> Save as recipe
              </Button>
            ) : (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveRecipe();
                }}
              >
                <Input
                  autoFocus
                  aria-label="Recipe name"
                  placeholder="Name, e.g. Dark night drive"
                  value={recipeName}
                  maxLength={80}
                  onChange={(e) => setRecipeName(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setRecipeName(null)}
                  className="w-64"
                />
                <Button type="submit" disabled={!recipeName.trim()}>
                  Save
                </Button>
                <Button type="button" variant="ghost" onClick={() => setRecipeName(null)}>
                  Cancel
                </Button>
              </form>
            )}
          </div>
          <Card>
            <CardContent className="flex flex-col gap-4 pt-5">
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="What to make">
                {(
                  [
                    { value: "single", title: "Single video", text: style ? `One video from this part, captioned "${style.name}".` : "One video from this part." },
                    { value: "batch", title: "Batch of videos", text: "5 to 20 different versions to choose from: clips shuffled, caption styles mixed." },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={effectiveMode === o.value}
                    aria-disabled={o.value === "single" && multiPart}
                    onClick={() => !(o.value === "single" && multiPart) && setMode(o.value)}
                    className={cn(
                      "rounded-lg p-4 text-left",
                      effectiveMode === o.value ? "border-2 border-primary" : "border hover:bg-secondary/60",
                      o.value === "single" && multiPart && "cursor-not-allowed opacity-50 hover:bg-transparent",
                    )}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {o.value === "batch" ? <Layers className="size-4" aria-hidden /> : <Clapperboard className="size-4" aria-hidden />} {o.title}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {o.value === "single" && multiPart ? `Uses one part; you chose ${chosen.length}. Untick parts in the Part step to make a single video.` : o.text}
                    </p>
                  </button>
                ))}
              </div>
              {effectiveMode === "single" ? (
                <Segmented
                  label="How to build it"
                  value={singleMode}
                  onChange={setSingleMode}
                  options={[
                    { value: "auto", label: "Auto: render now" },
                    { value: "step", label: "Step by step: preview first" },
                  ]}
                />
              ) : (
                <div className="flex flex-col gap-1">
                  <Segmented
                    label="How many videos"
                    value={String(batchSize) as `${BatchSize}`}
                    onChange={(v) => setBatchSize(Number(v) as BatchSize)}
                    options={BATCH_SIZES.map((n) => ({ value: String(n) as `${BatchSize}`, label: String(n) }))}
                  />
                  {useParts && (
                    <p className="text-sm">
                      {multiPart ? (
                        <>
                          Over {chosen.length} parts, taken in turn: <span className="font-medium">{chosen.map((p) => p.name).join(", ")}</span>
                          {batchSize < chosen.length && <span className="text-amber-700"> (only the first {batchSize} get a video)</span>}
                          {chosen.some((p, i) => chosen.findIndex((q) => q.startMs === p.startMs && q.endMs === p.endMs) !== i) && (
                            <span className="block text-amber-700">
                              Some of these parts cover exactly the same stretch, so their videos are the same part. Edit a part (pencil) in the Part step to move it.
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          Part: <span className="font-medium">{chosen[0].name}</span>
                        </>
                      )}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    They render one after another on this PC: about {Math.max(1, Math.round((batchSize * Math.max(length, 5000) * 4) / 60_000))} minutes for{" "}
                    {batchSize} videos of {Math.round(length / 1000)} s. You can leave the page.
                  </p>
                </div>
              )}
              <Segmented
                label="Cut pace"
                value={pacing}
                onChange={setPacing}
                options={[
                  { value: "steady", label: "Slow (about 6 s)" },
                  { value: "smart", label: "Medium (about 3 s)" },
                  { value: "energy", label: "Fast (every bar)" },
                ]}
              />
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium">Footage moods</span>
                {moods.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No moods yet: footage comes from clips tagged with moods.{" "}
                    <Link href="/library" className="font-medium underline">
                      Tag clips in the Library
                    </Link>
                    .
                  </p>
                ) : (
                  <div role="group" aria-label="Footage moods" className="flex flex-wrap gap-1.5">
                    {moods.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={moodIds.includes(m.id)}
                        onClick={() => setMoodIds(moodIds.includes(m.id) ? moodIds.filter((x) => x !== m.id) : [...moodIds, m.id])}
                        className={cn(
                          "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm",
                          moodIds.includes(m.id) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-secondary",
                        )}
                      >
                        {m.name}
                        <span className={cn("text-xs", moodIds.includes(m.id) ? "opacity-70" : "text-muted-foreground")}>{m.clips}</span>
                      </button>
                    ))}
                  </div>
                )}
                <FootageNote
                  moodIds={moodIds}
                  moods={moods}
                  plan={plan}
                  lengthMs={length}
                  batch={effectiveMode === "batch"}
                  onShuffle={() => setShuffle((n) => n + 1)}
                />
              </div>
            </CardContent>
          </Card>
          {effectiveMode === "single" && singleMode === "auto" && <Warnings warnings={warnings} />}
          {effectiveMode === "batch" && (
            <p className="text-sm text-muted-foreground">
              Each video is checked against the TikTok, Instagram and YouTube buttons; warnings show on the results wall.
            </p>
          )}
        </div>
      )}

      {step === "preview" && style && source && (
        <div className="flex flex-wrap items-start gap-6">
          <CaptionPreview style={style.settings} font={font} source={source} className="min-w-[300px] flex-[1_1_380px]" />
          <div className="flex min-w-[260px] flex-[1_1_280px] flex-col gap-3 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Part</dt>
              <dd className="tabular-nums">
                {formatMs(range.startMs)} – {formatMs(range.endMs)} ({formatMs(length)})
              </dd>
              <dt className="text-muted-foreground">Caption style</dt>
              <dd>{style.name}</dd>
            </dl>
            <Warnings warnings={warnings} />
            <p className="text-muted-foreground">The MP4 is drawn by the same code as this preview, so it will look the same.</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <Button variant="outline" onClick={() => (index > 0 ? setStep(steps[index - 1]) : router.push("/make"))}>
          <ArrowLeft aria-hidden /> Back
        </Button>
        {blocker && step !== "cut" && !lengthError && <span className="ml-auto text-sm text-muted-foreground">{blocker}</span>}
        {isLast && step !== "cut" ? (
          <Button onClick={render} disabled={busy || Boolean(blocker)}>
            {effectiveMode === "batch" ? <Layers aria-hidden /> : <Clapperboard aria-hidden />}{" "}
            {busy ? "Starting…" : effectiveMode === "batch" ? `Render ${batchSize} videos` : "Render video"}
          </Button>
        ) : (
          <Button onClick={() => setStep(steps[index + 1])} disabled={Boolean(lengthError) || (step === "style" && !styleIds.length) || (step === "look" && Boolean(blocker))}>
            Next <ArrowRight aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) {
    return (
      <p className="flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        <Check className="size-4" aria-hidden /> No caption sits behind TikTok, Instagram or YouTube buttons.
      </p>
    );
  }
  return (
    <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4" aria-hidden /> Some captions sit behind app buttons
      </p>
      <ul className="mt-1 list-disc pl-5">
        {warnings.slice(0, 5).map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      {warnings.length > 5 && <p className="mt-1">…and {warnings.length - 5} more.</p>}
    </div>
  );
}

function FootageNote({
  moodIds,
  moods,
  plan,
  lengthMs,
  batch,
  onShuffle,
}: {
  moodIds: string[];
  moods: { id: string; name: string }[];
  plan: { cuts: ClipCut[]; poolSize: number; shots: number; onBeat: boolean } | null;
  lengthMs: number;
  batch: boolean;
  onShuffle: () => void;
}) {
  const names = moods.filter((m) => moodIds.includes(m.id)).map((m) => m.name);
  const find = (
    <Link href={`/library?tab=stock&q=${encodeURIComponent(names.join(" "))}`} className="font-medium underline">
      Find more footage
    </Link>
  );
  if (!moodIds.length) return <p className="text-sm text-muted-foreground">Pick one or more moods: the footage is cut on the beat from clips with them.</p>;
  if (!plan) return <p className="text-sm text-muted-foreground">Planning the shots…</p>;
  if (plan.poolSize === 0)
    return (
      <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
        No ready clips have these moods yet, so the video will use the plain background. {find}.
      </p>
    );
  const short = plan.poolSize < plan.shots;
  return (
    <div
      className={cn("flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2 text-sm", short ? "bg-amber-50 text-amber-900" : "bg-secondary/60")}
    >
      <span>
        {batch ? "Each video: " : ""}
        {plan.shots} shot{plan.shots === 1 ? "" : "s"}, {plan.onBeat ? "cut on the beat" : "evenly (no beats found)"}, about{" "}
        {(lengthMs / plan.shots / 1000).toFixed(1)} s each, from {plan.poolSize} clip{plan.poolSize === 1 ? "" : "s"}.
        {short && <> Some clips repeat. {find}.</>}
        {batch && !short && " Every video gets its own shuffle."}
      </span>
      {!batch && (
        <Button variant="outline" size="sm" onClick={onShuffle}>
          <Shuffle aria-hidden /> Shuffle clips
        </Button>
      )}
    </div>
  );
}
