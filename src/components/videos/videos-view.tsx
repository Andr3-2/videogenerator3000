"use client";

import { AlertTriangle, Captions, Download, FolderOpen, Scissors, Send, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FilterBar, FilterChip, FilterGroup, NoMatches } from "@/components/ui/filters";
import { SearchField } from "@/components/ui/search-field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Select } from "@/components/ui/select";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { AssetCard, CARD_GRID } from "@/components/ui/asset-card";
import { DataTable, ViewSwitch, useListView, useSortedRows, type Column } from "@/components/ui/data-table";
import { ActionMenu, type MenuItem } from "@/components/ui/menu";
import { SelectionBar, useSelection } from "@/components/ui/selection";
import { CheckField } from "@/components/captions/controls";
import { PostDialog } from "@/components/posting/post-dialog";
import { refreshStatus } from "@/components/shell/status";
import { anyFilter } from "@/lib/url-filters";
import { useHover } from "@/lib/use-hover";
import { useUrlFilters } from "@/lib/use-url-filters";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { filterVideos, groupVideos, songsIn, summarize, type VideoKind, type VideoSummary } from "@/lib/video-groups";
import { useVideoRows } from "./video-list";

const KINDS: { value: VideoKind | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "clips", label: "Clips" },
  { value: "lyric", label: "Lyric videos" },
];

const madeOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const isBatch = (s: VideoSummary) => s.href.startsWith("/batches/");

/** The Videos page: every batch and lyric video the band has made, as cards or a table, found by search, song and kind. */
export function VideosView() {
  const rows = useVideoRows("/api/videos");
  // ?q=…&song=…&kind=clips|lyric (and ?view=list&sort=…): kept in the address, so Back and a shared link come back to the same list.
  const [filters, setFilters] = useUrlFilters(["q", "song", "kind"] as const);
  const [view, setView] = useListView("grid");
  const songId = filters.song;
  const kind: VideoKind | null = filters.kind === "clips" || filters.kind === "lyric" ? filters.kind : null;
  const clear = () => setFilters({ q: null, song: null, kind: null });
  const [posting, setPosting] = useState<VideoSummary[] | null>(null);
  const [deleting, setDeleting] = useState<VideoSummary[] | null>(null);

  const songs = rows ? songsIn(rows) : [];
  const all = rows ? groupVideos(rows) : null;
  // Each kind's count with the other filters on.
  const countOf = (k: VideoKind | null) => (all ? filterVideos(all, { songId, kind: k, query: filters.q }).length : undefined);
  const items = all ? filterVideos(all, { songId, kind, query: filters.q }).map(summarize) : null;

  function menuFor(s: VideoSummary): (MenuItem | false)[] {
    const batch = isBatch(s);
    return [
      { label: "Open", icon: FolderOpen, href: s.href },
      batch
        ? s.ready > 0 && { label: `Download ${s.ready} ready`, icon: Download, href: `/api/builds/${s.key}/download`, download: true }
        : s.ready > 0 && { label: "Download", icon: Download, href: `/api/videos/${s.key}/file?download=1`, download: true },
      s.postable.length > 0 && { label: batch ? `Post ${s.postable.length} starred…` : "Post…", icon: Send, onSelect: () => setPosting([s]) },
      { label: "Delete…", icon: Trash2, destructive: true, onSelect: () => setDeleting([s]) },
    ];
  }

  const columns: Column<VideoSummary>[] = [
    {
      key: "song",
      label: "Song",
      natural: "asc",
      sortValue: (s) => s.songTitle,
      cell: (s) => (
        <Link href={s.href} className="font-medium hover:underline">
          {s.songTitle}
        </Link>
      ),
    },
    { key: "kind", label: "Kind", natural: "asc", sortValue: (s) => s.kindLabel, className: "whitespace-nowrap", cell: (s) => s.kindLabel },
    { key: "part", label: "Part", natural: "asc", sortValue: (s) => s.part, cell: (s) => <span className="tabular-nums">{s.part}</span> },
    {
      key: "style",
      label: "Caption style",
      natural: "asc",
      sortValue: (s) => s.style,
      cell: (s) => s.style ?? <span className="text-muted-foreground">deleted</span>,
    },
    { key: "starred", label: "Starred", align: "right", sortValue: (s) => s.starred, cell: (s) => (s.starred ? s.starred : "") },
    {
      key: "ready",
      label: "Ready",
      align: "right",
      className: "whitespace-nowrap",
      sortValue: (s) => s.ready,
      cell: (s) =>
        s.working ? (
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Spinner className="size-3.5" aria-hidden /> {s.status}
          </span>
        ) : (
          s.status
        ),
    },
    { key: "made", label: "Made", sortValue: (s) => s.createdAt, cell: (s) => <span className="whitespace-nowrap">{madeOn(s.createdAt)}</span> },
    {
      key: "more",
      label: "Actions",
      hideLabel: true,
      align: "right",
      cell: (s) => <ActionMenu items={menuFor(s)} label={`More for ${s.songTitle}, ${s.kindLabel}`} size="sm" />,
    },
  ];
  const { sorted, sort, onSort } = useSortedRows(items ?? [], columns, { key: "made", dir: "desc" });
  const shown = view === "list" ? sorted : (items ?? []);
  const sel = useSelection(shown.map((s) => s.key));
  const picked = shown.filter((s) => sel.picked.includes(s.key));
  const toPost = picked.flatMap((s) => s.postable);

  function finished() {
    sel.clear();
    refreshStatus();
  }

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

      <div className="flex flex-wrap items-start gap-3">
        <FilterBar active={anyFilter(filters)} onClear={clear} className="flex-1">
          <SearchField value={filters.q ?? ""} onChange={(v) => setFilters({ q: v || null })} label="Search videos" placeholder="Search song, part or style" />
          <FilterGroup label="Kind">
            {KINDS.map((o) => (
              <FilterChip key={o.label} active={kind === o.value} onClick={() => setFilters({ kind: o.value })} label={o.label} count={countOf(o.value)} />
            ))}
          </FilterGroup>
          <Select
            aria-label="Song"
            value={songId ?? ""}
            onChange={(song) => setFilters({ song: song || null })}
            options={[{ value: "", label: "All songs" }, ...songs.map((s) => ({ value: s.id, label: s.title }))]}
            className="min-w-40"
          />
        </FilterBar>
        <ViewSwitch value={view} onChange={setView} />
      </div>

      {items !== null && items.length > 0 && (
        <SelectionBar sel={sel} what="videos" hint="Tick videos to post or delete them together. Shift-click selects a range.">
          <Button
            size="sm"
            variant="outline"
            disabled={!toPost.length}
            title={toPost.length ? undefined : "Nothing ready to post: a batch posts its starred videos."}
            onClick={() => setPosting(picked)}
          >
            <Send aria-hidden /> Post{toPost.length ? ` ${toPost.length}` : ""}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(picked)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        </SelectionBar>
      )}

      {items === null ? (
        <ul className={CARD_GRID} role="status" aria-label="Loading videos">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i}>
              <Skeleton className="aspect-[9/16]" />
            </li>
          ))}
        </ul>
      ) : items.length === 0 ? (
        rows?.length ? (
          <NoMatches what="videos" onClear={clear} />
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing made yet. Generate clips from a song, or a lyric video from a video in the Library.
          </p>
        )
      ) : view === "list" ? (
        <DataTable
          label="Videos"
          rows={sorted}
          columns={columns}
          rowKey={(s) => s.key}
          sort={sort}
          onSort={onSort}
          sel={sel}
          rowLabel={(s) => `${s.songTitle}, ${s.kindLabel}`}
          minWidth={860}
        />
      ) : (
        <ul className={CARD_GRID}>
          {items.map((s, i) => (
            <li key={s.key}>
              <VideoCard
                s={s}
                index={i}
                menu={menuFor(s)}
                picked={sel.isPicked(s.key)}
                selecting={sel.count > 0}
                onSelect={(on, shift) => sel.toggle(s.key, on, shift)}
              />
            </li>
          ))}
        </ul>
      )}

      {posting && (
        <PostDialog
          videos={posting.flatMap((s) => s.postable).map((v, i) => ({ id: v.id, index: i + 1 }))}
          songTitle={new Set(posting.map((s) => s.songTitle)).size === 1 ? posting[0].songTitle : null}
          onClose={() => setPosting(null)}
          onPosted={() => {
            setPosting(null);
            finished();
          }}
        />
      )}
      {deleting && (
        <DeleteVideosDialog
          items={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            finished();
          }}
        />
      )}
    </section>
  );
}

/** A batch or a video as a card: a frame from it (playing while hovered), the song, part and how far it got. */
function VideoCard({
  s,
  index,
  menu,
  picked,
  selecting,
  onSelect,
}: {
  s: VideoSummary;
  index: number;
  menu: (MenuItem | false)[];
  picked: boolean;
  selecting: boolean;
  onSelect: (on: boolean, shift: boolean) => void;
}) {
  const { hover, props } = useHover();
  return (
    <AssetCard
      href={s.href}
      openLabel={`Open ${s.kindLabel.toLowerCase()} of ${s.songTitle}`}
      style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
      stack={isBatch(s)}
      hoverProps={props}
      picked={picked}
      selecting={selecting}
      onSelect={onSelect}
      menu={menu}
      title={s.songTitle}
      media={
        <>
          {s.thumbId ? (
            <VideoFrame id={s.thumbId} play={hover} />
          ) : s.working ? (
            <span className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/80">
              <Spinner className="size-4" aria-hidden /> {s.status}
            </span>
          ) : (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-xs text-white/80">
              <AlertTriangle className="size-5 text-amber-400" aria-hidden /> {s.status}
            </span>
          )}
          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white">{s.kindLabel}</span>
          {s.starred > 0 && (
            <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded bg-black/65 px-1.5 py-0.5 text-[11px] text-amber-300">
              <Star className="size-3 fill-current" aria-hidden /> {s.starred}
            </span>
          )}
        </>
      }
      status={
        <>
          <span className="block truncate tabular-nums" title={s.part}>
            {s.part}
          </span>
          <span className="inline-flex items-center gap-1">
            {s.working > 0 && <Spinner className="size-3" aria-hidden />}
            {s.status}
          </span>
        </>
      }
    />
  );
}

/** A frame from the video (#t=0.5) that plays, muted, while `play`. */
function VideoFrame({ id, play }: { id: string; play: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(ref);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (play) v.play().catch(() => {});
    else if (!v.paused) {
      v.pause();
      v.currentTime = 0.5;
    }
  }, [play]);
  return <video ref={ref} src={`/api/videos/${id}/file#t=0.5`} muted loop playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />;
}

/** Delete batches and videos. A batch keeps its starred videos unless asked; posts not sent yet go with their videos. */
function DeleteVideosDialog({ items, onClose, onDone }: { items: VideoSummary[]; onClose: () => void; onDone: () => void }) {
  const [starredToo, setStarredToo] = useState(false);
  const [busy, setBusy] = useState(false);
  const batches = items.filter(isBatch);
  const starred = batches.reduce((n, s) => n + s.starred, 0);
  const rendering = items.filter((s) => s.rendering).length;
  const one = items.length === 1;
  async function remove() {
    setBusy(true);
    let failed = 0;
    for (const s of items) {
      const url = isBatch(s) ? `/api/builds/${s.key}?videos=${starredToo ? "all" : "rest"}` : `/api/videos/${s.key}`;
      const res = await fetch(url, { method: "DELETE" }).catch(() => null);
      if (!res?.ok) failed++;
    }
    setBusy(false);
    toast(
      failed
        ? { title: `${items.length - failed} deleted`, description: `${failed} couldn't be deleted (still rendering?).`, variant: "error" }
        : { title: one ? "Deleted" : `${items.length} deleted` },
    );
    onDone();
  }
  return (
    <Dialog open onClose={onClose} title={one ? `Delete this ${items[0].kindLabel.toLowerCase()}?` : `Delete ${items.length} items?`}>
      <ul className="list-disc pl-5 text-sm text-muted-foreground">
        <li>Posts not sent yet are cancelled with their videos; what&apos;s already posted stays on the platforms.</li>
        {starred > 0 && !starredToo && <li>Starred videos in {batches.length === 1 ? "the batch" : "batches"} are kept.</li>}
        {rendering > 0 && <li>A video that is rendering right now is kept: cancel the batch first, or delete it when it&apos;s done.</li>}
      </ul>
      {starred > 0 && <CheckField label={`Delete the ${starred} starred video${starred === 1 ? "" : "s"} too`} checked={starredToo} onChange={setStarredToo} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Keep {one ? "it" : "them"}
        </Button>
        <Button variant="destructive" disabled={busy} onClick={remove}>
          Delete{one ? "" : ` ${items.length}`}
        </Button>
      </div>
    </Dialog>
  );
}
