"use client";

import { useEffect, useRef } from "react";
import { cropBox, isVertical, type Framing } from "@/lib/clip-framing";
import type { Trim } from "./trim-editor";

// The video's address never changes with the part (that reloaded it, flickering, as the start moved): it jumps to the
// part's start once loaded, and the loop below keeps it inside the part.

/**
 * The clip as it will be, from its original (with sound): played at 9:16 with the chosen crop (or over blurred edges)
 * and looping the chosen part, so unsaved trim and crop changes show straight away. Uses the same box as the
 * conversion (cropBox), so it shows what saving will make. `video` is the element PlayerSurface controls
 * (click / Space / wheel).
 */
export function ClipPreview({
  clipId,
  width,
  height,
  framing,
  trim,
  video,
  unsaved = false,
  className,
}: {
  clipId: string;
  width: number;
  height: number;
  framing: Framing;
  trim: Trim;
  video: React.RefObject<HTMLVideoElement | null>;
  /** Labels it "Preview · not saved". */
  unsaved?: boolean;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(trim);
  // The loop below reads the latest part, and jumps into it when the playhead is outside.
  useEffect(() => {
    latest.current = trim;
  }, [trim]);

  const crop = framing.fit === "crop" || isVertical(width, height);

  // Keep playback inside the part, and draw the blurred background (blur fit) from the same video.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      const { start, end } = latest.current;
      const ms = v.currentTime * 1000;
      if (ms >= end || ms < start - 250) v.currentTime = start / 1000;
      const c = canvas.current;
      if (!crop && c && v.readyState >= 2) c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [video, crop]);

  /** Jump to the part and play with sound; if the browser won't allow sound before a click, play muted. */
  const start = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    v.currentTime = latest.current.start / 1000;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => undefined);
    });
  };

  const box = cropBox(width, height, framing);
  return (
    <div className={className} style={{ position: "relative", overflow: "hidden", background: "black" }}>
      {crop ? (
        <video
          ref={video}
          src={`/api/clips/${clipId}/original`}
          onLoadedMetadata={start}
          playsInline
          className="absolute max-w-none"
          // The box fills the frame: scale the video up by 1/box and shift it so the box sits at the top left.
          style={{ width: `${100 / box.w}%`, height: `${100 / box.h}%`, left: `${(-box.x / box.w) * 100}%`, top: `${(-box.y / box.h) * 100}%` }}
        />
      ) : (
        <>
          <canvas ref={canvas} width={108} height={192} aria-hidden className="absolute inset-0 size-full scale-110 blur-xl brightness-90" />
          <video ref={video} src={`/api/clips/${clipId}/original`} onLoadedMetadata={start} playsInline className="absolute inset-0 size-full object-contain" />
        </>
      )}
      {unsaved && (
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white">Preview · not saved</span>
      )}
    </div>
  );
}
