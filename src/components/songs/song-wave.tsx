"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { BARS, barsOf } from "@/lib/wave-bars";

/** A song's waveform as a small picture (song cards), drawn in the text colour. Empty until it's loaded. */
export function SongWave({ songId, className }: { songId: string; className?: string }) {
  const [bars, setBars] = useState<number[] | null>(null);
  useEffect(() => {
    let current = true;
    fetch(`/api/songs/${songId}/peaks`)
      .then((r) => (r.ok ? r.json() : null))
      .then((p: { peaks: number[] } | null) => current && p && setBars(barsOf(p.peaks)))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [songId]);
  if (!bars) return null;
  return (
    <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" aria-hidden className={cn("animate-rise-in", className)}>
      {bars.map((v, i) => {
        const h = Math.max(4, v * 100);
        return <rect key={i} x={i + 0.15} width={0.7} y={(100 - h) / 2} height={h} rx={0.3} fill="currentColor" />;
      })}
    </svg>
  );
}
