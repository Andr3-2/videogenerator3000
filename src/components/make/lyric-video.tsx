"use client";

import { ArrowLeft, Check, Clapperboard, Film, Music, SlidersHorizontal, Type } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleThumbnail } from "@/components/captions/style-thumbnail";
import type { Clip } from "@/components/library/clip-library";
import { refreshStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { checkPieces, defaultPieces, lyricRange, piecesForVideo } from "@/lib/lyric-video";
import { cn, formatMs } from "@/lib/utils";
import { sampleWords } from "@/remotion/timeline";
import { LyricTimeline, type LyricDraft } from "./lyric-timeline";

// Make a lyric video (src/lib/lyric-video.ts): 1. a video from the library (pieces cut from a source aren't listed:
// their source is), 2. a song, 3. a caption style, 4. the timeline: where the footage goes on the song. The timeline is
// kept in this browser per video and song, so leaving the page doesn't lose it.

type Song = { id: string; title: string; durationMs: number | null; analysisStatus: string };
type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };

const mmss = (ms: number) => formatMs(ms).split(".")[0];
const draftKey = (sourceId: string, songId: string) => `lyric-draft:${sourceId}:${songId}`;

/** The saved timeline for this video and song, if it still fits them; else the footage from its start under the whole song. */
function loadDraft(sourceId: string, songId: string, songMs: number, footageMs: number): LyricDraft {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey(sourceId, songId)) ?? "null") as LyricDraft | null;
    if (saved && Array.isArray(saved.pieces) && lyricRange(songMs, saved.startMs, saved.endMs).ok && !checkPieces(saved.pieces, songMs, footageMs)) return saved;
  } catch {
    // unreadable: start again
  }
  return { pieces: defaultPieces(songMs, footageMs), startMs: 0, endMs: songMs };
}

export function LyricVideoMaker({ initialSource }: { initialSource: string | null }) {
  const router = useRouter();
  const [videos, setVideos] = useState<Clip[] | null>(null);
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [styles, setStyles] = useState<Style[] | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [sourceId, setSourceId] = useState<string | null>(initialSource);
  const [songId, setSongId] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ key: string; value: LyricDraft } | null>(null);
  const [dirtyTiming, setDirtyTiming] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [v, s, st, f] = await Promise.all([fetch("/api/clips"), fetch("/api/songs"), fetch("/api/caption-styles"), fetch("/api/fonts")]);
    if (f.ok) setFonts(await f.json());
    setVideos(v.ok ? ((await v.json()) as Clip[]).filter((c) => c.status === "done" && !c.parentId && (c.originalDurationMs ?? c.durationMs)) : []);
    setSongs(s.ok ? await s.json() : []);
    setStyles(st.ok ? await st.json() : []);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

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
  const style = styles?.find((s) => s.id === styleId) ?? styles?.[0] ?? null;
  const font = fonts.find((f) => f.id === style?.fontId) ?? FALLBACK_FONT;
  const range = timeline ? lyricRange(songMs, timeline.startMs, timeline.endMs) : null;
  const inVideo = timeline ? piecesForVideo(timeline.pieces, timeline.startMs, timeline.endMs) : [];
  const blocker = !source
    ? "Pick a video."
    : !song
      ? "Pick a song."
      : !styleId
        ? "Pick a caption style."
        : range && !range.ok
          ? range.error
          : !inVideo.length
            ? "Put some footage on the song."
            : dirtyTiming
              ? "Save or undo the lyric timing first."
              : null;
  const ready = !blocker && !!timeline;

  async function render() {
    if (!ready || !timeline) return;
    setStarting(true);
    setError(null);
    const res = await fetch("/api/builds/lyric", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId, songId, captionStyleId: styleId, songStartMs: timeline.startMs, songEndMs: timeline.endMs, pieces: timeline.pieces }),
    });
    const body = await res.json().catch(() => null);
    setStarting(false);
    if (!res.ok) return setError(body?.error ?? "Couldn't start the video.");
    refreshStatus();
    toast({ title: "Lyric video rendering", description: `${mmss(body.durationMs)} long. It's on its page while it renders.` });
    router.push(`/videos/${body.videoId}`);
  }
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <Link href="/" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Songs
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Lyric video</h1>
          <p className="text-sm text-muted-foreground">
            {range?.ok && timeline
              ? `${mmss(range.durationMs)} long, ${inVideo.length} piece${inVideo.length === 1 ? "" : "s"} of footage.`
              : "One video from your library behind a song, cut and lined up with its lyrics."}
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          {blocker && <span className="text-sm text-muted-foreground">{blocker}</span>}
          <Button onClick={render} disabled={!ready || starting}>
            {starting ? <Spinner aria-hidden /> : <Clapperboard aria-hidden />} Render lyric video
          </Button>
        </span>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}

      <Section n={1} Icon={Film} title="Pick a video" done={!!source}>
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
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3">
            {videos.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  aria-pressed={v.id === sourceId}
                  onClick={() => {
                    setSourceId(v.id);
                  }}
                  className="group flex w-full flex-col gap-1 text-left text-xs"
                >
                  <span
                    className={cn(
                      "relative block aspect-[9/16] overflow-hidden rounded-lg border bg-black",
                      v.id === sourceId ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "group-hover:shadow-md",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/clips/${v.id}/thumb?v=${v.version}`} alt="" className="absolute inset-0 size-full object-cover" />
                    <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[11px] tabular-nums text-white">
                      {mmss(v.originalDurationMs ?? v.durationMs ?? 0)}
                    </span>
                  </span>
                  <span className="truncate font-medium">{v.name ?? "Untitled"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section n={2} Icon={Music} title="Pick a song" done={!!song}>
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
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm disabled:opacity-50",
                      s.id === songId ? "bg-secondary font-semibold" : "hover:bg-secondary/60",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-5 place-items-center rounded-full border",
                        s.id === songId && "border-transparent bg-foreground text-background",
                      )}
                    >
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

      <Section n={3} Icon={Type} title="Pick a caption style" done={!!styleId}>
        {styles === null ? <Loading /> : <StylePicker styles={styles} fonts={fonts} value={styleId} onChange={setStyleId} />}
      </Section>

      <Section n={4} Icon={SlidersHorizontal} title="Line the footage up with the song" done={!!timeline && !!range?.ok && inVideo.length > 0 && !dirtyTiming}>
        {!source || !song || !timeline ? (
          <p className="text-sm text-muted-foreground">Pick a video and a song first.</p>
        ) : !style ? (
          <p className="text-sm text-muted-foreground">Make a caption style first, under Caption styles.</p>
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

      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
        {blocker && <span className="text-sm text-muted-foreground">{blocker}</span>}
        <Button onClick={render} disabled={!ready || starting}>
          {starting ? <Spinner aria-hidden /> : <Clapperboard aria-hidden />} Render lyric video
        </Button>
      </div>
    </div>
  );
}

function Section({ n, Icon, title, done, children }: { n: number; Icon: typeof Film; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2.5 text-lg font-semibold">
        <span
          className={cn(
            "grid size-7 place-items-center rounded-full border text-xs tabular-nums",
            done ? "animate-pop-in border-transparent bg-emerald-600 text-white" : "",
          )}
          aria-hidden
        >
          {done ? <Check className="size-4" /> : n}
        </span>
        <Icon className="size-4 text-muted-foreground" aria-hidden /> {title}
      </h2>
      {children}
    </section>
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
