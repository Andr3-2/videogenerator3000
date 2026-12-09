"use client";

import { Pause, Play, RotateCcw, RotateCw, Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { mediaControl, type MediaTarget } from "@/lib/media-target";
import { cn, formatMs } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * The app's player controls, under any video, song or preview: back 5 s, play/pause, forward 5 s, a timeline to jump
 * anywhere, and the time. Works with an HTML <video>/<audio> or Remotion's player (give `durationMs` for that one).
 * The element may appear after this mounts (once its data loads); it's picked up when it does.
 */
export function MediaControls({
  target,
  durationMs,
  offsetMs,
  offsetLabel = "in the song",
  timeline = true,
  volume = false,
  range,
  className,
  children,
}: {
  target: React.RefObject<MediaTarget | null>;
  /** Needed for Remotion's player; an HTML element knows its own length. */
  durationMs?: number;
  /** Where the start is in something longer (a preview of part of a song): shown as a tooltip on the time. */
  offsetMs?: number | null;
  offsetLabel?: string;
  /** Leave the timeline out when the page shows its own (the lyric-video timeline). */
  timeline?: boolean;
  /** A mute button and volume slider, for players without PlayerSurface (where scrolling sets the volume). */
  volume?: boolean;
  /** Only this part plays (a trimmed clip looping inside its original): the timeline and skips stay within it. */
  range?: { start: number; end: number };
  className?: string;
  /** Shown after the buttons, in place of the timeline and time when there's no timeline. */
  children?: React.ReactNode;
}) {
  const [el, setEl] = useState<MediaTarget | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ms, setMs] = useState(0);
  const [total, setTotal] = useState(durationMs ?? 0);
  const [level, setLevel] = useState(1);
  const unmuted = useRef(1);
  const dragging = useRef(false);

  // Notice the element when it appears or is replaced (a new source can remount it).
  useEffect(() => {
    const check = () => setEl((prev) => (prev === target.current ? prev : target.current));
    const first = requestAnimationFrame(check);
    const t = setInterval(check, 400);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(t);
    };
  }, [target]);

  useEffect(() => {
    const m = mediaControl(el, durationMs);
    if (!m) return;
    let raf = 0;
    const read = () => {
      const now = m.isPlaying();
      setPlaying(now);
      setTotal(m.durationMs());
      setLevel(m.getVolume());
      if (!dragging.current) setMs(Math.round(m.currentMs() / 50) * 50);
      return now;
    };
    const loop = () => {
      if (read()) raf = requestAnimationFrame(loop);
      else raf = 0;
    };
    const onEvent = () => {
      if (!raf) loop();
    };
    const stop = m.listen(onEvent);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      stop();
    };
  }, [el, durationMs]);

  const control = () => mediaControl(target.current, durationMs);
  const from = range?.start ?? 0;
  const skip = (sec: number) => {
    const m = control();
    if (!m) return;
    if (range) m.seekTo(Math.min(Math.max(m.currentMs() + sec * 1000, range.start), range.end - 100));
    else m.seekBy(sec);
    setMs(m.currentMs());
  };
  const toggle = () => {
    const m = control();
    if (!m) return;
    if (m.isPlaying()) m.pause();
    else m.play();
  };
  const length = Math.max(range ? range.end - range.start : total, 0);
  const at = Math.min(Math.max(ms - from, 0), length);
  const setVolume = (v: number) => {
    if (v > 0) unmuted.current = v;
    setLevel(v);
    control()?.setVolume(v);
  };
  const VolumeIcon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;

  return (
    <div className={cn("flex w-full items-center gap-1.5 text-xs tabular-nums", className)}>
      <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Back 5 seconds" title="Back 5 s (←)" onClick={() => skip(-5)} disabled={!el}>
        <RotateCcw aria-hidden />
      </Button>
      <Button size="icon" variant="outline" className="size-9 shrink-0 rounded-full" aria-label={playing ? "Pause" : "Play"} title={`${playing ? "Pause" : "Play"} (Space)`} onClick={toggle} disabled={!el}>
        {playing ? <Pause aria-hidden className="fill-current" /> : <Play aria-hidden className="fill-current" />}
      </Button>
      <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Forward 5 seconds" title="Forward 5 s (→)" onClick={() => skip(5)} disabled={!el}>
        <RotateCw aria-hidden />
      </Button>
      {timeline ? (
        <>
          <input
            type="range"
            aria-label="Position"
            aria-valuetext={`${formatMs(at)} of ${formatMs(length)}`}
            min={0}
            max={Math.max(length, 1)}
            step={100}
            value={at}
            disabled={!el || !length}
            onPointerDown={() => (dragging.current = true)}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setMs(from + v);
              control()?.seekTo(from + v);
            }}
            className="mx-1 min-w-0 flex-1 accent-primary"
          />
          <span
            className="shrink-0 text-muted-foreground"
            title={offsetMs != null ? `${formatMs(offsetMs + at)} ${offsetLabel}` : undefined}
          >
            {formatMs(at).replace(/\.\d$/, "")} / {formatMs(length).replace(/\.\d$/, "")}
          </span>
        </>
      ) : (
        children
      )}
      {volume && (
        <>
          <Button
            size="icon"
            variant="ghost"
            className="size-8 shrink-0"
            aria-label={level === 0 ? "Unmute" : "Mute"}
            onClick={() => setVolume(level === 0 ? unmuted.current || 1 : 0)}
            disabled={!el}
          >
            <VolumeIcon aria-hidden />
          </Button>
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.05}
            value={level}
            disabled={!el}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="hidden w-20 shrink-0 accent-primary sm:block"
          />
        </>
      )}
    </div>
  );
}
