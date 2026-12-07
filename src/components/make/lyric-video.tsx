"use client";

import { ArrowLeft, Check, Clapperboard, Film, Music, Pause, Play, Type } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleThumbnail } from "@/components/captions/style-thumbnail";
import type { Clip } from "@/components/library/clip-library";
import { PlayerSurface } from "@/components/player-surface";
import { refreshStatus } from "@/components/shell/status";
import { TimeInput } from "@/components/time-input";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { lyricLength } from "@/lib/lyric-video";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { cn, formatMs } from "@/lib/utils";
import { sampleWords } from "@/remotion/timeline";

// Make a lyric video (src/lib/lyric-video.ts): 1. a video from the library, 2. a song, 3. where each starts, 4. a
// caption style, then render the whole thing (pieces cut from a source aren't listed: their source is): until the song or the footage ends, whichever is first.

type Song = { id: string; title: string; durationMs: number | null; analysisStatus: string };
type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };

const mmss = (ms: number) => formatMs(ms).split(".")[0];

export function LyricVideoMaker({ initialSource }: { initialSource: string | null }) {
  const router = useRouter();
  const [videos, setVideos] = useState<Clip[] | null>(null);
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [styles, setStyles] = useState<Style[] | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [sourceId, setSourceId] = useState<string | null>(initialSource);
  const [songId, setSongId] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [footageStartS, setFootageStartS] = useState(0);
  const [songStartS, setSongStartS] = useState(0);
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
  const length =
    source && song?.durationMs
      ? lyricLength({ songMs: song.durationMs, songStartMs: songStartS * 1000, footageMs, footageStartMs: footageStartS * 1000 })
      : null;
  const ready = !!(source && song && styleId && length?.ok);

  async function render() {
    if (!ready) return;
    setStarting(true);
    setError(null);
    const res = await fetch("/api/builds/lyric", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceId, songId, footageStartMs: footageStartS * 1000, songStartMs: songStartS * 1000, captionStyleId: styleId }),
    });
    const body = await res.json().catch(() => null);
    setStarting(false);
    if (!res.ok) return setError(body?.error ?? "Couldn't start the video.");
    refreshStatus();
    toast({ title: "Lyric video rendering", description: `${mmss(body.durationMs)} long. It's on its page while it renders.` });
    router.push(`/videos/${body.videoId}`);
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <Link href="/" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Songs
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Lyric video</h1>
          <p className="text-sm text-muted-foreground">
            {length?.ok
              ? `${mmss(length.durationMs)} long: it ends when the ${length.endsWith === "song" ? "song" : "footage"} ends.`
              : "One video from your library behind the whole song, with its lyrics."}
          </p>
        </div>
        <Button onClick={render} disabled={!ready || starting}>
          {starting ? <Spinner aria-hidden /> : <Clapperboard aria-hidden />} Render lyric video
        </Button>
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
                    setFootageStartS(0);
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
                      setSongStartS(0);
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

      <Section n={3} Icon={Play} title="Where each starts" done={!!length?.ok}>
        {!source || !song ? (
          <p className="text-sm text-muted-foreground">Pick a video and a song first.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <StartPicker
              key={`v-${source.id}`}
              kind="video"
              src={`/api/clips/${source.id}/original`}
              label="The footage starts at"
              lengthMs={footageMs}
              seconds={footageStartS}
              onChange={setFootageStartS}
            />
            <StartPicker
              key={`a-${song.id}`}
              kind="audio"
              src={`/api/songs/${song.id}/audio`}
              label="The song starts at"
              lengthMs={song.durationMs ?? 0}
              seconds={songStartS}
              onChange={setSongStartS}
            />
            {length && !length.ok && <p className="text-sm text-red-800 md:col-span-2">{length.error}</p>}
          </div>
        )}
      </Section>

      <Section n={4} Icon={Type} title="Pick a caption style" done={!!styleId}>
        {styles === null ? <Loading /> : <StylePicker styles={styles} fonts={fonts} value={styleId} onChange={setStyleId} />}
      </Section>

      <div className="flex justify-end border-t pt-4">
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

/** A player for the footage or the song, with "Start here" to take the playhead as the start point. */
function StartPicker({
  kind,
  src,
  label,
  lengthMs,
  seconds,
  onChange,
}: {
  kind: "video" | "audio";
  src: string;
  label: string;
  lengthMs: number;
  seconds: number;
  onChange: (s: number) => void;
}) {
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  usePauseWhenHidden(media);
  const maxS = Math.max(Math.floor(lengthMs / 1000) - 1, 0);
  const events = {
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    preload: "metadata" as const,
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-3 text-sm">
      <span className="font-medium">{label}</span>
      {kind === "video" ? (
        <PlayerSurface target={media} keyboard={false} className="overflow-hidden rounded-lg bg-black">
          <video ref={media} src={src} className="aspect-video w-full object-contain" playsInline {...events} />
        </PlayerSurface>
      ) : (
        <>
          <audio ref={media} src={src} {...events} />
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => (playing ? media.current?.pause() : media.current?.play().catch(() => undefined))}
          >
            {playing ? <Pause aria-hidden /> : <Play aria-hidden />} {playing ? "Pause" : "Play the song"}
          </Button>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <TimeInput seconds={seconds} max={maxS} onChange={onChange} label={label} />
        <span className="text-xs text-muted-foreground">of {mmss(lengthMs)}</span>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => onChange(Math.min(Math.floor(media.current?.currentTime ?? 0), maxS))}
          title="Use where it's playing now"
        >
          Start here
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (!media.current) return;
            media.current.currentTime = seconds;
            media.current.play().catch(() => undefined);
          }}
        >
          Play from {mmss(seconds * 1000)}
        </Button>
      </div>
    </div>
  );
}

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
