"use client";

import { Captions, Scissors } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { filterVideos, groupVideos, songsIn, type VideoKind } from "@/lib/video-groups";
import { VideoList, useVideoRows } from "./video-list";

const KINDS: { value: VideoKind | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "clips", label: "Clips" },
  { value: "lyric", label: "Lyric videos" },
];

/** The Videos page: every batch and lyric video the band has made, filtered by song and kind. */
export function VideosView({ initialSong, initialKind }: { initialSong: string | null; initialKind: string | null }) {
  const rows = useVideoRows("/api/videos");
  const [songId, setSongId] = useState<string | null>(initialSong);
  const [kind, setKind] = useState<VideoKind | null>(initialKind === "clips" || initialKind === "lyric" ? initialKind : null);

  // Keep the filters in the address, so Back and a shared link come back to the same list.
  const update = (song: string | null, k: VideoKind | null) => {
    setSongId(song);
    setKind(k);
    const params = new URLSearchParams();
    if (song) params.set("song", song);
    if (k) params.set("kind", k);
    const q = params.toString();
    window.history.replaceState(null, "", q ? `/videos?${q}` : "/videos");
  };

  const songs = rows ? songsIn(rows) : [];
  const items = rows ? filterVideos(groupVideos(rows), { songId, kind }) : null;

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Videos</h1>
          <p className="mt-1 text-sm text-muted-foreground">Everything you&apos;ve made: open a batch or a video to watch it, download it or post it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/lyric-video" className={buttonVariants({ variant: "outline" })}>
            <Captions aria-hidden /> Generate video
          </Link>
          <Link href="/make" className={buttonVariants()}>
            <Scissors aria-hidden /> Generate clips
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Kind" className="inline-flex rounded-md border bg-card p-0.5">
          {KINDS.map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={kind === o.value}
              onClick={() => update(songId, o.value)}
              className={cn(
                "min-h-8 rounded px-3 text-sm",
                kind === o.value ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Song</span>
          <select
            value={songId ?? ""}
            onChange={(e) => update(e.target.value || null, kind)}
            className="h-9 rounded-md border bg-card px-2"
          >
            <option value="">All songs</option>
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="rounded-xl border bg-card p-2">
        {items === null ? (
          <div className="flex flex-col gap-2 p-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : items.length ? (
          <VideoList items={items} showSong />
        ) : (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {rows?.length ? "No videos match these filters." : "Nothing made yet. Generate clips from a song, or a lyric video from a video in the Library."}
          </p>
        )}
      </div>
    </section>
  );
}
