"use client";

import { Captions, Film, Layers, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { formatMs } from "@/lib/utils";
import type { VideoItem, VideoRow } from "@/lib/video-groups";

const STATUS: Record<string, string> = { queued: "Waiting", running: "Rendering", done: "Ready", failed: "Failed", paused: "Paused" };

/** Made videos from `url`, reloaded every 5 s (renders finish in the background). Null while the first load runs. */
export function useVideoRows(url: string) {
  const [rows, setRows] = useState<{ url: string; rows: VideoRow[] } | null>(null);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      const res = await fetch(url).catch(() => null);
      if (!stop && res?.ok) setRows({ url, rows: await res.json() });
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

/**
 * A list of made content: a batch is one row that opens its results wall; a single or lyric video opens its page.
 * `showSong` adds the song's name (the Videos page, which lists every song's videos).
 */
export function VideoList({ items, showSong = false }: { items: VideoItem[]; showSong?: boolean }) {
  return (
    <ul className="flex flex-col">
      {items.map((item) => (
        <li key={item.kind === "batch" ? item.buildId : item.row.id} className="border-t first:border-t-0">
          {item.kind === "batch" ? <BatchRow rows={item.rows} showSong={showSong} /> : <SingleRow row={item.row} showSong={showSong} />}
        </li>
      ))}
    </ul>
  );
}

const rowClass = "flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-2.5 text-sm hover:bg-secondary/50";

function SongName({ row }: { row: VideoRow }) {
  return <span className="min-w-40 font-medium">{row.songTitle ?? "Deleted song"}</span>;
}

function BatchRow({ rows, showSong }: { rows: VideoRow[]; showSong: boolean }) {
  const r = rows[0];
  const ready = rows.filter((x) => x.status === "done").length;
  const working = rows.filter((x) => x.status === "queued" || x.status === "running").length;
  const starred = rows.filter((x) => x.isFavourite).length;
  const partCount = new Set(rows.map((x) => `${x.startMs}-${x.endMs}`)).size;
  const partNames = [...new Set(rows.map((x) => x.partName).filter(Boolean))];
  return (
    <Link href={`/batches/${r.buildId}`} className={rowClass}>
      {showSong && <SongName row={r} />}
      <span className="inline-flex items-center gap-1.5 font-medium">
        <Layers className="size-4 text-muted-foreground" aria-hidden /> Batch of {rows.length}
      </span>
      <span className="tabular-nums">
        {partCount > 1
          ? `${partCount} parts${partNames.length ? `: ${partNames.join(", ")}` : ""}`
          : `${r.partName ? `${r.partName}, ` : ""}${formatMs(r.startMs)} – ${formatMs(r.endMs)}`}
      </span>
      {starred > 0 && (
        <span className="inline-flex items-center gap-1 text-amber-600">
          <Star className="size-3.5 fill-current" aria-hidden /> {starred}
        </span>
      )}
      <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
        {working > 0 && <Spinner className="size-3.5" aria-hidden />}
        {working > 0 ? `${ready} of ${rows.length} ready` : `${ready} ready`}
      </span>
    </Link>
  );
}

function SingleRow({ row: r, showSong }: { row: VideoRow; showSong: boolean }) {
  const lyric = r.mode === "lyric";
  const Icon = lyric ? Captions : Film;
  return (
    <Link href={`/videos/${r.id}`} className={rowClass}>
      {showSong && <SongName row={r} />}
      <span className="inline-flex items-center gap-1.5 font-medium">
        <Icon className="size-4 text-muted-foreground" aria-hidden /> {lyric ? "Lyric video" : "Video"}
      </span>
      <span className="tabular-nums">
        {formatMs(r.startMs)} – {formatMs(r.endMs)}
      </span>
      <span className="text-muted-foreground">{r.styleName ?? "deleted style"}</span>
      {r.isFavourite && <Star className="size-3.5 fill-current text-amber-600" aria-label="Starred" />}
      <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
        {r.status === "running" && <Spinner className="size-3.5" aria-hidden />}
        {STATUS[r.status] ?? r.status}
        {r.status === "running" ? ` ${Math.round(r.progress * 100)}%` : ""}
      </span>
    </Link>
  );
}
