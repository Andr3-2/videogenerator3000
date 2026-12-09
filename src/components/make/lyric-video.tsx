"use client";

import { ArrowLeft, ArrowRight, Check, Clapperboard, Film, Music, Search, SlidersHorizontal, Type } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleThumbnail } from "@/components/captions/style-thumbnail";
import type { Clip } from "@/components/library/clip-library";
import type { Mood } from "@/components/library/mood-picker";
import { refreshStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { checkPieces, defaultPieces, footageSpan, lyricRange, piecesForVideo } from "@/lib/lyric-video";
import { cn, formatMs } from "@/lib/utils";
import { sampleWords } from "@/remotion/timeline";
import { LyricTimeline, type LyricDraft } from "./lyric-timeline";

// Make a lyric video (src/lib/lyric-video.ts), one step at a time: 1. a video from the library (pieces cut from a
// source aren't listed: their source is, with their tags), found by name or tag, 2. a song, 3. a caption style,
// 4. the timeline: where the footage goes on the song. The video runs from the first piece of footage to the end of
// the last (footageSpan); the rest of the song is left out. The timeline is kept in this browser per video and song,
// so leaving the page doesn't lose it.

type Song = { id: string; title: string; durationMs: number | null; analysisStatus: string };
type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };
type StepId = "video" | "song" | "style" | "timeline";
const STEPS: { id: StepId; title: string; Icon: typeof Film }[] = [
  { id: "video", title: "Video", Icon: Film },
  { id: "song", title: "Song", Icon: Music },
  { id: "style", title: "Caption", Icon: Type },
  { id: "timeline", title: "Line up", Icon: SlidersHorizontal },
];

const mmss = (ms: number) => formatMs(ms).split(".")[0];
const draftKey = (sourceId: string, songId: string) => `lyric-draft:${sourceId}:${songId}`;

/**
 * The saved timeline for this video and song, if it still fits them; else the footage from its start under the song
 * from its start. The timeline always shows the whole song (start and end follow the footage when rendering).
 */
function loadDraft(sourceId: string, songId: string, songMs: number, footageMs: number): LyricDraft {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey(sourceId, songId)) ?? "null") as LyricDraft | null;
    if (saved && Array.isArray(saved.pieces) && !checkPieces(saved.pieces, songMs, footageMs)) return { ...saved, startMs: 0, endMs: songMs };
  } catch {
    // unreadable: start again
  }
  return { pieces: defaultPieces(songMs, footageMs), startMs: 0, endMs: songMs };
}

export function LyricVideoMaker({ initialSource }: { initialSource: string | null }) {
  const router = useRouter();
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [moods, setMoods] = useState<Mood[]>([]);
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [styles, setStyles] = useState<Style[] | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [sourceId, setSourceId] = useState<string | null>(initialSource);
  const [songId, setSongId] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [step, setStep] = useState<StepId>(initialSource ? "song" : "video");
  const [draft, setDraft] = useState<{ key: string; value: LyricDraft } | null>(null);
  const [dirtyTiming, setDirtyTiming] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [v, s, st, f, m] = await Promise.all([fetch("/api/clips"), fetch("/api/songs"), fetch("/api/caption-styles"), fetch("/api/fonts"), fetch("/api/moods")]);
    if (f.ok) setFonts(await f.json());
    if (m.ok) setMoods(await m.json());
    setClips(v.ok ? await v.json() : []);
    setSongs(s.ok ? await s.json() : []);
    setStyles(st.ok ? await st.json() : []);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // The videos to pick from: top-level, ready, with a length. (GET /api/clips gives a source the tags of its pieces too.)
  const videos = useMemo(() => clips?.filter((c) => c.status === "done" && !c.parentId && (c.originalDurationMs ?? c.durationMs)) ?? null, [clips]);

  const source = videos?.find((v) => v.id === sourceId) ?? null;
  const song = songs?.find((s) => s.id === songId) ?? null;
  const footageMs = source ? (source.originalDurationMs ?? source.durationMs ?? 0) : 0;
  const songMs = song?.durationMs ?? 0;
  const key = source && song && songMs ? draftKey(source.id, song.id) : null;
  // A new video or song: its own timeline (the saved one, or a fresh one).
  const timeline = key && draft?.key === key ? draft.value : key ? loadDraft(source!.id, song!.id, songMs, footageMs) : null;
  function setTimeline(value: LyricDraft) {
    if (!key) return;
    setDraft({ key, value });
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // storage full or off: the timeline lasts until the page is closed
    }
  }
  const style = styles?.find((s) => s.id === styleId) ?? null;
  const font = fonts.find((f) => f.id === style?.fontId) ?? FALLBACK_FONT;
  // What's rendered: the part of the song with footage.
  const span = timeline ? footageSpan(timeline.pieces) : null;
  const range = span ? lyricRange(songMs, span.startMs, span.endMs) : null;
  const inVideo = timeline && span ? piecesForVideo(timeline.pieces, span.startMs, span.endMs) : [];
  const blocker = !source
    ? "Pick a video."
    : !song
      ? "Pick a song."
      : !style
        ? "Pick a caption style."
        : !inVideo.length
          ? "Put some footage on the song."
          : range && !range.ok
            ? range.error
            : dirtyTiming
              ? "Save or undo the lyric timing first."
              : null;
  const ready = !blocker && !!timeline && !!span;

  const done: Record<StepId, boolean> = { video: !!source, song: !!song, style: !!style, timeline: ready };
  const index = STEPS.findIndex((s) => s.id === step);
  /** A step can be opened once every step before it is done. */
  const reachable = (i: number) => STEPS.slice(0, i).every((s) => done[s.id]);

  async function render() {
    if (!ready || !timeline || !span) return;
    setStarting(true);
    setError(null);
    const res = await fetch("/api/builds/lyric", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId, songId, captionStyleId: styleId, songStartMs: span.startMs, songEndMs: span.endMs, pieces: timeline.pieces }),
    });
    const body = await res.json().catch(() => null);
    setStarting(false);
    if (!res.ok) return setError(body?.error ?? "Couldn't start the video.");
    refreshStatus();
    toast({ title: "Lyric video rendering", description: `${mmss(body.durationMs)} long. It's on its page while it renders.` });
    router.push(`/videos/${body.videoId}`);
  }

  const summary = [source?.name ?? (source ? "Untitled video" : null), song?.title, style?.name].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <Link href="/" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Songs
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Lyric video</h1>
          <p className="text-sm text-muted-foreground">
            {range?.ok && step === "timeline"
              ? `${mmss(range.durationMs)} long (${mmss(span!.startMs)}–${mmss(span!.endMs)} of the song), ${inVideo.length} piece${inVideo.length === 1 ? "" : "s"} of footage.`
              : summary || "One video from your library behind a song, cut and lined up with its lyrics."}
          </p>
        </div>
        {step === "timeline" && (
          <span className="flex flex-wrap items-center gap-2">
            {blocker && <span className="text-sm text-muted-foreground">{blocker}</span>}
            <Button onClick={render} disabled={!ready || starting}>
              {starting ? <Spinner aria-hidden /> : <Clapperboard aria-hidden />} Render lyric video
            </Button>
          </span>
        )}
      </div>

      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={!reachable(i)}
              aria-current={s.id === step ? "step" : undefined}
              onClick={() => setStep(s.id)}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1 disabled:opacity-50",
                s.id === step ? "border-primary bg-primary text-primary-foreground" : done[s.id] ? "text-foreground hover:bg-secondary" : "text-muted-foreground hover:bg-secondary",
              )}
            >
              <span className="tabular-nums">{done[s.id] && s.id !== step ? <Check className="size-3.5" aria-label="done" /> : i + 1}</span> {s.title}
            </button>
          </li>
        ))}
      </ol>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}

      <div key={step} className="animate-rise-in">
        {step === "video" && (
          <Section Icon={Film} title="Pick a video">
            {videos === null ? (
              <Loading />
            ) : videos.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No videos in the library yet.{" "}
                <Link href="/library" className="underline underline-offset-2">
                  Add one in the Library
                </Link>
                .
              </p>
            ) : (
              <VideoPicker
                videos={videos}
                moods={moods}
                value={sourceId}
                onChange={(id) => {
                  setSourceId(id);
                  setStep("song");
                }}
              />
            )}
          </Section>
        )}

        {step === "song" && (
          <Section Icon={Music} title="Pick a song">
            {songs === null ? (
              <Loading />
            ) : songs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No songs yet: upload one under Songs.</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-xl border bg-card">
                {songs.map((s) => {
                  const analysed = s.analysisStatus === "ready";
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        aria-pressed={s.id === songId}
                        disabled={!analysed}
                        onClick={() => {
                          setSongId(s.id);
                          setStep("style");
                        }}
                        className={cn(
                          "flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm disabled:opacity-50",
                          s.id === songId ? "bg-secondary font-semibold" : "hover:bg-secondary/60",
                        )}
                      >
                        <span className={cn("grid size-5 place-items-center rounded-full border", s.id === songId && "border-transparent bg-foreground text-background")}>
                          {s.id === songId && <Check className="size-3.5" aria-hidden />}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{s.title}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">{analysed ? mmss(s.durationMs ?? 0) : "Not analysed yet"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
        )}

        {step === "style" && (
          <Section Icon={Type} title="Pick a caption style">
            {styles === null ? (
              <Loading />
            ) : (
              <StylePicker
                styles={styles}
                fonts={fonts}
                value={styleId}
                onChange={(id) => {
                  setStyleId(id);
                  setStep("timeline");
                }}
              />
            )}
          </Section>
        )}

        {step === "timeline" && (
          <Section Icon={SlidersHorizontal} title="Line the footage up with the song">
            {!source || !song || !timeline || !style ? (
              <p className="text-sm text-muted-foreground">Pick a video, a song and a caption style first.</p>
            ) : (
              <LyricTimeline
                key={key}
                source={{ id: source.id, name: source.name, footageMs }}
                song={{ id: song.id, title: song.title, durationMs: songMs }}
                style={style.settings}
                font={font}
                draft={timeline}
                onDraft={setTimeline}
                onDirtyTiming={setDirtyTiming}
              />
            )}
          </Section>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <Button variant="outline" onClick={() => setStep(STEPS[index - 1].id)} disabled={index === 0}>
          <ArrowLeft aria-hidden /> Back
        </Button>
        {step === "timeline" ? (
          <span className="flex flex-wrap items-center gap-2">
            {blocker && <span className="text-sm text-muted-foreground">{blocker}</span>}
            <Button onClick={render} disabled={!ready || starting}>
              {starting ? <Spinner aria-hidden /> : <Clapperboard aria-hidden />} Render lyric video
            </Button>
          </span>
        ) : (
          <Button onClick={() => setStep(STEPS[index + 1].id)} disabled={!done[step]}>
            Next <ArrowRight aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}

function Section({ Icon, title, children }: { Icon: typeof Film; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2.5 text-lg font-semibold">
        <Icon className="size-4 text-muted-foreground" aria-hidden /> {title}
      </h2>
      {children}
    </section>
  );
}

/** The library's videos, found by name or by tag (a source counts the tags of the pieces cut from it). */
function VideoPicker({ videos, moods, value, onChange }: { videos: Clip[]; moods: Mood[]; value: string | null; onChange: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  // Only tags some video has, most used first.
  const used = moods
    .map((m) => ({ ...m, count: videos.filter((v) => v.moodIds.includes(m.id)).length }))
    .filter((m) => m.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const q = query.trim().toLowerCase();
  const shown = videos.filter((v) => (!q || (v.name ?? "untitled").toLowerCase().includes(q)) && tags.every((t) => v.moodIds.includes(t)));
  const toggle = (id: string) => setTags((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const moodName = new Map(moods.map((m) => [m.id, m.name]));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search videos by name" className="w-56 pl-8" />
        </span>
        {used.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by tag">
            {used.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={tags.includes(m.id)}
                onClick={() => toggle(m.id)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs",
                  tags.includes(m.id) ? "border-transparent bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {m.name} <span className="tabular-nums opacity-70">{m.count}</span>
              </button>
            ))}
            {(tags.length > 0 || q) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7"
                onClick={() => {
                  setTags([]);
                  setQuery("");
                }}
              >
                Clear
              </Button>
            )}
          </div>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No video matches. Try fewer tags or another name.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3">
          {shown.map((v) => (
            <li key={v.id}>
              <button type="button" aria-pressed={v.id === value} onClick={() => onChange(v.id)} className="group flex w-full flex-col gap-1 text-left text-xs">
                <span
                  className={cn(
                    "relative block aspect-[9/16] overflow-hidden rounded-lg border bg-black",
                    v.id === value ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "group-hover:shadow-md",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/clips/${v.id}/thumb?v=${v.version}`} alt="" className="absolute inset-0 size-full object-cover" />
                  <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[11px] tabular-nums text-white">{mmss(v.originalDurationMs ?? v.durationMs ?? 0)}</span>
                </span>
                <span className="truncate font-medium">{v.name ?? "Untitled"}</span>
                {v.moodIds.length > 0 && (
                  <span className="truncate text-[11px] text-muted-foreground">
                    {v.moodIds
                      .map((t) => moodName.get(t))
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const Loading = () => <div className="h-24 animate-pulse rounded-lg bg-secondary/60" aria-hidden />;

function StylePicker({ styles, fonts, value, onChange }: { styles: Style[]; fonts: FontInfo[]; value: string | null; onChange: (id: string) => void }) {
  const words = useMemo(() => sampleWords(), []);
  if (!styles.length) return <p className="text-sm text-muted-foreground">No caption styles yet: make one under Caption styles.</p>;
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
      {styles.map((st) => (
        <li key={st.id}>
          <button type="button" aria-pressed={st.id === value} onClick={() => onChange(st.id)} className="group flex w-full flex-col gap-1.5 text-left text-sm">
            <span
              className={cn(
                "relative block overflow-hidden rounded-lg border bg-black",
                st.id === value ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "group-hover:shadow-md",
              )}
            >
              <StyleThumbnail words={words} style={st.settings} font={fonts.find((f) => f.id === st.fontId) ?? FALLBACK_FONT} />
            </span>
            <span className="truncate font-medium">{st.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
