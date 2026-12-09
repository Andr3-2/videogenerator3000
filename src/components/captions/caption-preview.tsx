"use client";

import { Player, type PlayerRef } from "@remotion/player";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CaptionFont, CaptionSettings } from "@/lib/caption-settings";
import type { PlatformId } from "@/lib/platforms";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { cn, formatMs } from "@/lib/utils";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CaptionVideo, type ClipShot } from "@/remotion/caption-video";
import { FRAME, sampleWords, type CaptionWord } from "@/remotion/timeline";
import { PlayerSurface } from "@/components/player-surface";
import { Toggle } from "./controls";
import { OverlayControls, PlatformOverlay } from "./platform-overlay";

export type PreviewSource = { words: CaptionWord[]; audioSrc: string | null; audioStartMs: number; durationMs: number; clips?: ClipShot[] };

const PREVIEW_MAX_MS = 30_000;

export function samplePreview(): PreviewSource {
  const words = sampleWords();
  return { words, audioSrc: null, audioStartMs: 0, durationMs: words[words.length - 1].endMs + 1200 };
}

type SongWord = { lineIndex: number; text: string; startMs: number; endMs: number; isEmphasis: boolean };

/** An analysed song's lyrics and audio for the preview: the given part, or else its first 30 seconds of singing. */
export function songPreview(songId: string, songWords: SongWord[], range?: { startMs: number; endMs: number }): PreviewSource | null {
  if (!songWords.length && !range) return null;
  const start = range ? range.startMs : Math.max(songWords[0].startMs - 500, 0);
  const end = range ? range.endMs : Math.min(start + PREVIEW_MAX_MS, songWords[songWords.length - 1].endMs + 1000);
  const words = songWords
    .filter((w) => w.startMs >= start && w.startMs < end)
    .map((w) => ({ ...w, startMs: w.startMs - start, endMs: Math.min(w.endMs, end) - start }));
  return { words, audioSrc: `/api/songs/${songId}/audio`, audioStartMs: start, durationMs: end - start };
}

export function CaptionPreview({
  style,
  font,
  source,
  className,
  fitHeight,
}: {
  style: CaptionSettings;
  font: CaptionFont;
  source: PreviewSource;
  className?: string;
  /** Shrink the player so the whole page fits the window's height (the caption designer). */
  fitHeight?: boolean;
}) {
  const [platform, setPlatform] = useState<PlatformId | null>("tiktok");
  const [zones, setZones] = useState(false);
  const [background, setBackground] = useState<"dark" | "light">("dark");
  const playerRef = useRef<PlayerRef>(null);
  // Stop when you leave the page; start looping again when you come back (the preview has no controls).
  usePauseWhenHidden(playerRef, { resume: true });
  const durationInFrames = Math.max(Math.ceil((source.durationMs / 1000) * FRAME.fps), 30);
  const inputProps = useMemo(
    () => ({ words: source.words, style, font, audioSrc: source.audioSrc, audioStartMs: source.audioStartMs, background, clips: source.clips }),
    [source, style, font, background],
  );

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <OverlayControls platform={platform} onPlatform={setPlatform} zones={zones} onZones={setZones} />
        <Toggle label="Light background" checked={background === "light"} onChange={(v) => setBackground(v ? "light" : "dark")} />
      </div>
      <PlayerSurface
        target={playerRef}
        className={cn(
          "mx-auto w-full max-w-[360px] cursor-pointer overflow-hidden rounded-xl border bg-black shadow-sm",
          // 9:16 at the height left under the page header, preview options and warning line.
          fitHeight && "min-[1100px]:max-w-[min(360px,calc((100vh-360px)*9/16))]",
        )}
      >
        <Player
          ref={playerRef}
          component={CaptionVideo}
          inputProps={inputProps}
          durationInFrames={durationInFrames}
          compositionWidth={FRAME.width}
          compositionHeight={FRAME.height}
          fps={FRAME.fps}
          style={{ width: "100%", aspectRatio: "9 / 16" }}
          loop
          autoPlay
          controls={false}
          clickToPlay={false}
          doubleClickToFullscreen={false}
          spaceKeyToPlayOrPause={false}
          acknowledgeRemotionLicense
        />
        <PlatformOverlay platform={platform} zones={zones} />
      </PlayerSurface>
      <SeekBar player={playerRef} durationInFrames={durationInFrames} songStartMs={source.audioSrc ? source.audioStartMs : null} />
    </div>
  );
}

/** Keeps the preview's text measurement in step with the composition by loading the same font. */
export function useLoadedFont(font: CaptionFont) {
  const [ready, setReady] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const done = () => !cancelled && setReady((n) => n + 1);
    if (!font.url) {
      done();
      return;
    }
    const face = new FontFace(font.family, `url(${font.url})`, { weight: "100 900" });
    face
      .load()
      .then((f) => document.fonts.add(f))
      .catch(() => undefined)
      .finally(done);
    return () => {
      cancelled = true;
    };
  }, [font.family, font.url]);
  return ready;
}

/**
 * Under the preview (the platform overlay covers the player's own): play/pause, where it is, and a bar to jump
 * anywhere. With a song, it also says where that is in the song.
 */
function SeekBar({ player, durationInFrames, songStartMs }: { player: React.RefObject<PlayerRef | null>; durationInFrames: number; songStartMs: number | null }) {
  const [frame, setFrame] = useState(0);
  // The preview starts playing on its own (autoPlay); its events keep this right from then on.
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    p.addEventListener("frameupdate", onFrame);
    p.addEventListener("play", onPlay);
    p.addEventListener("pause", onPause);
    return () => {
      p.removeEventListener("frameupdate", onFrame);
      p.removeEventListener("play", onPlay);
      p.removeEventListener("pause", onPause);
    };
  }, [player]);
  const ms = (frame / FRAME.fps) * 1000;
  const total = (durationInFrames / FRAME.fps) * 1000;
  return (
    <div className="mx-auto flex w-full max-w-[360px] items-center gap-2 text-xs tabular-nums">
      <Button size="icon" variant="outline" className="size-8 shrink-0" aria-label={playing ? "Pause" : "Play"} onClick={() => player.current?.toggle()}>
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </Button>
      <input
        type="range"
        aria-label="Position in the preview"
        min={0}
        max={Math.max(durationInFrames - 1, 0)}
        step={1}
        value={Math.min(frame, durationInFrames - 1)}
        onChange={(e) => {
          const f = Number(e.target.value);
          player.current?.seekTo(f);
          setFrame(f);
        }}
        className="min-w-0 flex-1 accent-primary"
      />
      <span className="shrink-0 text-muted-foreground" title={songStartMs !== null ? `${formatMs(songStartMs + ms)} in the song` : undefined}>
        {formatMs(ms)} / {formatMs(total)}
      </span>
    </div>
  );
}
