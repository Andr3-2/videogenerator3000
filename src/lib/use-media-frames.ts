"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Follow a playing <audio>/<video> frame by frame without React state: `onFrame(ms, playing)` runs on every animation
 * frame while it plays, and once when it pauses, seeks or this starts. The caller moves what it needs directly (a
 * playhead's style), or sets state only when something it shows changes, so a whole page isn't redrawn 60 times a
 * second.
 */
export function useMediaFrames(media: React.RefObject<HTMLMediaElement | null>, onFrame: (ms: number, playing: boolean) => void) {
  const callback = useRef(onFrame);
  useEffect(() => {
    callback.current = onFrame;
  });
  useEffect(() => {
    const el = media.current;
    if (!el) return;
    let raf = 0;
    let running = false;
    const report = () => callback.current(el.currentTime * 1000, !el.paused);
    const tick = () => {
      report();
      if (el.paused) running = false;
      else raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (running || el.paused) return;
      running = true;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      running = false;
      report();
    };
    // "playing" also fires after buffering; "timeupdate" is a safety net if the frame loop ever stopped.
    el.addEventListener("play", start);
    el.addEventListener("playing", start);
    el.addEventListener("timeupdate", start);
    el.addEventListener("pause", stop);
    el.addEventListener("seeked", report);
    // Already playing (or paused somewhere): show it in the next frame.
    running = true;
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("play", start);
      el.removeEventListener("playing", start);
      el.removeEventListener("timeupdate", start);
      el.removeEventListener("pause", stop);
      el.removeEventListener("seeked", report);
    };
  }, [media]);
}

export type SongPeaks = { perSecond: number; peaks: Float32Array };

/**
 * The song's waveform from the server (GET /api/songs/[id]/peaks, worked out once and cached there): values 0-1.
 * Null while it loads; "missing" when there's none (the vocals of a song not analysed since they were added).
 */
export function useSongPeaks(songId: string, track: "song" | "vocals"): SongPeaks | null | "missing" {
  const [peaks, setPeaks] = useState<{ key: string; value: SongPeaks | "missing" } | null>(null);
  const key = `${songId}:${track}`;
  useEffect(() => {
    let alive = true;
    fetch(`/api/songs/${songId}/peaks${track === "vocals" ? "?track=vocals" : ""}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ perSecond: number; peaks: number[] }>) : null))
      .then((p) => {
        if (!alive) return;
        setPeaks({ key, value: p ? { perSecond: p.perSecond, peaks: Float32Array.from(p.peaks, (v) => v / 255) } : "missing" });
      })
      .catch(() => alive && setPeaks({ key, value: "missing" }));
    return () => {
      alive = false;
    };
  }, [songId, track, key]);
  return peaks?.key === key ? peaks.value : null;
}
