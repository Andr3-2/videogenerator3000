"use client";

import { Music } from "lucide-react";
import { useRef, useState } from "react";
import { MediaControls } from "@/components/media-controls";
import { PlayerSurface } from "@/components/player-surface";
import { formatMs } from "@/lib/utils";

// What the Generate pickers show: a video card that plays while hovered, and the players of the Space preview.

/** A library video's card picture: its thumbnail, playing muted from the original while the card is hovered. */
export function HoverVideoThumb({ clipId, version, durationMs }: { clipId: string; version: string | number; durationMs: number }) {
  const [hover, setHover] = useState(false);
  return (
    <span className="relative block aspect-[9/16]" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/clips/${clipId}/thumb?v=${version}`} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
      {/* Loaded only once hovered: a grid of originals would otherwise all start downloading. */}
      {hover && <video src={`/api/clips/${clipId}/original`} muted loop playsInline autoPlay className="absolute inset-0 size-full object-cover" />}
      <span className="absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[11px] tabular-nums text-white">{formatMs(durationMs).split(".")[0]}</span>
    </span>
  );
}

/** The library video with its sound, in the picker's preview. */
export function VideoPickPreview({ clipId }: { clipId: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <PlayerSurface target={ref} className="overflow-hidden rounded-lg bg-black">
        <video ref={ref} src={`/api/clips/${clipId}/original`} autoPlay playsInline className="block max-h-[60vh] w-full object-contain" />
      </PlayerSurface>
      <MediaControls target={ref} />
    </div>
  );
}

/** The song, in the picker's preview. */
export function SongPickPreview({ songId, title }: { songId: string; title: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <PlayerSurface target={ref} className="flex h-32 items-center justify-center gap-3 rounded-lg bg-secondary text-muted-foreground">
        <Music className="size-6" aria-hidden />
        <span className="font-medium text-foreground">{title}</span>
        <audio ref={ref} src={`/api/songs/${songId}/audio`} autoPlay />
      </PlayerSurface>
      <MediaControls target={ref} />
    </div>
  );
}
