"use client";

import { Captions, Scissors } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { FilterBar, FilterChip, FilterGroup, NoMatches } from "@/components/ui/filters";
import { SearchField } from "@/components/ui/search-field";
import { Skeleton } from "@/components/ui/skeleton";
import { anyFilter } from "@/lib/url-filters";
import { useUrlFilters } from "@/lib/use-url-filters";
import { filterVideos, groupVideos, songsIn, type VideoKind } from "@/lib/video-groups";
import { VideoList, useVideoRows } from "./video-list";

const KINDS: { value: VideoKind | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "clips", label: "Clips" },
  { value: "lyric", label: "Lyric videos" },
];

/** The Videos page: every batch and lyric video the band has made, found by search, song and kind. */
export function VideosView() {
  const rows = useVideoRows("/api/videos");
  // ?q=…&song=…&kind=clips|lyric: the filters stay in the address, so Back and a shared link come back to the same list.
  const [filters, setFilters] = useUrlFilters(["q", "song", "kind"] as const);
  const songId = filters.song;
  const kind: VideoKind | null = filters.kind === "clips" || filters.kind === "lyric" ? filters.kind : null;
  const clear = () => setFilters({ q: null, song: null, kind: null });

  const songs = rows ? songsIn(rows) : [];
  const all = rows ? groupVideos(rows) : null;
  // Each kind's count with the other filters on.
  const countOf = (k: VideoKind | null) => (all ? filterVideos(all, { songId, kind: k, query: filters.q }).length : undefined);
  const items = all ? filterVideos(all, { songId, kind, query: filters.q }) : null;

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

      <FilterBar active={anyFilter(filters)} onClear={clear}>
        <SearchField value={filters.q ?? ""} onChange={(v) => setFilters({ q: v || null })} label="Search videos" placeholder="Search song, part or style" />
        <FilterGroup label="Kind">
          {KINDS.map((o) => (
            <FilterChip key={o.label} active={kind === o.value} onClick={() => setFilters({ kind: o.value })} label={o.label} count={countOf(o.value)} />
          ))}
        </FilterGroup>
        <select
          aria-label="Song"
          value={songId ?? ""}
          onChange={(e) => setFilters({ song: e.target.value || null })}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="">All songs</option>
          {songs.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </FilterBar>

      {items === null ? (
        <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : items.length ? (
        <div className="rounded-xl border bg-card p-2">
          <VideoList items={items} showSong />
        </div>
      ) : rows?.length ? (
        <NoMatches what="videos" onClear={clear} />
      ) : (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Nothing made yet. Generate clips from a song, or a lyric video from a video in the Library.
        </p>
      )}
    </section>
  );
}
