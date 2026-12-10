"use client";

import { useEffect, useState } from "react";
import type { VideoRow } from "@/lib/video-groups";
import { keepIfSame } from "@/lib/same-json";

/** Made videos from `url`, reloaded every 5 s (renders finish in the background). Null while the first load runs. */
export function useVideoRows(url: string) {
  const [rows, setRows] = useState<{ url: string; rows: VideoRow[] } | null>(null);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      const res = await fetch(url).catch(() => null);
      if (stop || !res?.ok) return;
      const fresh: VideoRow[] = await res.json();
      // Unchanged (most polls): keep the same state, so the page doesn't redraw every card.
      if (!stop) setRows((prev) => (prev?.url === url && keepIfSame(prev.rows, fresh) === prev.rows ? prev : { url, rows: fresh }));
    };
    const t = setTimeout(load, 0);
    const i = setInterval(load, 5000);
    return () => {
      stop = true;
      clearTimeout(t);
      clearInterval(i);
    };
  }, [url]);
  return rows?.url === url ? rows.rows : null;
}
