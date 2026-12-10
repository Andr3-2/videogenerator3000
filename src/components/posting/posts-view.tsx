"use client";

import { CalendarClock, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { PostItem, type PostRow } from "./post-items";
import { BulkDatesDialog } from "./bulk-dates";
import { BulkCaptionDialog } from "./bulk-caption";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterBar, FilterChip, FilterGroup, NoMatches } from "@/components/ui/filters";
import { SearchField } from "@/components/ui/search-field";
import { useUrlFilters } from "@/lib/use-url-filters";
import { toast } from "@/components/ui/toast";
import { refreshStatus } from "@/components/shell/status";
import type { PlatformId } from "@/lib/platforms";
import { groupPosts, type PostGroup } from "@/lib/post-groups";
import { PLATFORM_COLOR, PLATFORM_NAME, POST_PLATFORMS } from "@/lib/posting";

type Tab = "upcoming" | "failed" | "sent";
const TABS: { value: Tab; label: string; query: string }[] = [
  { value: "upcoming", label: "Upcoming", query: "status=scheduled&status=sending" },
  { value: "failed", label: "Failed", query: "status=failed" },
  { value: "sent", label: "Posted", query: "status=sent" },
];
/** A post the search finds: its song, caption or title. */
const matches = (p: PostRow, q: string) => !q || [p.songTitle, p.text, p.title].some((t) => t?.toLowerCase().includes(q));
const isEditable = (p: PostRow) => p.status === "scheduled" || p.status === "failed";
const groupLabel = (g: PostGroup<PostRow>) =>
  g.key === "none" ? "Deleted videos" : `${g.songTitle ?? "Untitled song"} · ${g.mode === "batch" ? "batch" : "single video"}`;

/**
 * Every post as a list: what's coming up, what failed (to retry or move), and what's been posted.
 * Grouped by batch, then by platform, so one batch's captions on a platform can be changed together.
 */
export function PostsView() {
  // ?tab=failed&platform=tiktok&q=…: the tab and filters stay in the address.
  const [filters, setFilters] = useUrlFilters(["tab", "platform", "q"] as const);
  const tab: Tab = TABS.some((t) => t.value === filters.tab) ? (filters.tab as Tab) : "upcoming";
  const only = POST_PLATFORMS.find((p) => p === filters.platform) ?? null;
  const q = (filters.q ?? "").trim().toLowerCase();
  const [lists, setLists] = useState<Record<Tab, PostRow[]> | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"dates" | "remove" | null>(null);
  const [captionFor, setCaptionFor] = useState<{ platform: PlatformId; posts: PostRow[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [upcoming, failed, sent] = await Promise.all(TABS.map((t) => fetch(`/api/posts?${t.query}`).then((r) => r.json() as Promise<PostRow[]>)));
    setLists({ upcoming, failed, sent });
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  const moving = (lists?.upcoming.length ?? 0) > 0;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [moving, load]);

  const filtered = useMemo(() => (lists?.[tab] ?? []).filter((p) => (!only || p.platform === only) && matches(p, q)), [lists, tab, only, q]);
  /** How many a tab or platform would show with the other filters on. */
  const countIn = (t: Tab, platform: PlatformId | null) => lists?.[t].filter((p) => (!platform || p.platform === platform) && matches(p, q)).length;
  const groups = useMemo(() => groupPosts(filtered), [filtered]);
  // The order on screen, for Shift-click ranges.
  const list = useMemo(() => groups.flatMap((g) => g.platforms.flatMap((pg) => pg.posts)), [groups]);
  const editable = list.filter(isEditable);
  // Only what's still on screen and can change counts (a post may have gone to Buffer since it was ticked).
  const selected = editable.filter((p) => picked.has(p.id));
  const allOn = editable.length > 0 && selected.length === editable.length;
  const canSelect = tab !== "sent";

  function clearSelection() {
    setPicked(new Set());
    setAnchor(null);
  }
  function switchTab(t: Tab) {
    setFilters({ tab: t === "upcoming" ? null : t });
    clearSelection();
  }
  function filterPlatform(p: PlatformId | null) {
    setFilters({ platform: p });
    clearSelection();
  }
  function clearFilters() {
    setFilters({ platform: null, q: null });
    clearSelection();
  }
  function pick(index: number, on: boolean, shift: boolean) {
    const next = new Set(picked);
    const [from, to] = shift && anchor !== null ? [Math.min(anchor, index), Math.max(anchor, index)] : [index, index];
    for (const p of list.slice(from, to + 1)) {
      if (!isEditable(p)) continue;
      if (on) next.add(p.id);
      else next.delete(p.id);
    }
    setPicked(next);
    setAnchor(index);
  }
  /** Tick or untick a whole group's editable posts. */
  function pickMany(posts: PostRow[], on: boolean) {
    const next = new Set(picked);
    for (const p of posts.filter(isEditable)) {
      if (on) next.add(p.id);
      else next.delete(p.id);
    }
    setPicked(next);
  }
  function done(title: string, description?: string) {
    toast({ title, description });
    setDialog(null);
    setCaptionFor(null);
    clearSelection();
    refreshStatus();
    load();
  }
  const skippedNote = (n: number) => (n ? `${n} had already gone to Buffer and stayed as they were.` : undefined);
  async function bulk(body: object) {
    setBusy(true);
    const res = await fetch("/api/posts/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) {
      toast({ title: (await res.json().catch(() => null))?.error ?? "Couldn't change the posts.", variant: "error" });
      return null;
    }
    return (await res.json()) as { changed: number; skipped: number };
  }
  async function remove() {
    const r = await bulk({ action: "remove", ids: selected.map((p) => p.id) });
    if (r) done(`${r.changed} post${r.changed === 1 ? "" : "s"} removed`, skippedNote(r.skipped));
  }
  async function retry() {
    const now = new Date().toISOString();
    const r = await bulk({ action: "move", items: selected.map((p) => ({ id: p.id, scheduledAt: now })) });
    if (r) done(`Trying ${r.changed} post${r.changed === 1 ? "" : "s"} again`, skippedNote(r.skipped) ?? "They go out within a minute.");
  }
  // The selection's platform when it's all one, so its captions can be edited together.
  const selectedPlatforms = [...new Set(selected.map((p) => p.platform))];

  const groupBox = (posts: PostRow[], label: string) => {
    const mine = posts.filter(isEditable);
    if (!canSelect || !mine.length) return null;
    const on = mine.filter((p) => picked.has(p.id)).length;
    return (
      <input
        type="checkbox"
        aria-label={`Select ${label}`}
        title={`Select ${label}`}
        checked={on === mine.length}
        ref={(el) => {
          if (el) el.indeterminate = on > 0 && on < mine.length;
        }}
        onChange={() => pickMany(mine, on < mine.length)}
        className="size-4 accent-primary"
      />
    );
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Posts</h1>
        <Link href="/calendar" className="text-sm underline">
          See them on the calendar
        </Link>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b">
        <div role="tablist" className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.value}
              role="tab"
              type="button"
              aria-selected={tab === t.value}
              onClick={() => switchTab(t.value)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm",
                tab === t.value ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground",
                t.value === "failed" && (lists?.failed.length ?? 0) > 0 && "text-red-700",
              )}
            >
              {t.label}
              {lists ? ` (${countIn(t.value, only)})` : ""}
            </button>
          ))}
        </div>
      </div>
      <FilterBar active={!!only || !!q} onClear={clearFilters}>
        <SearchField value={filters.q ?? ""} onChange={(v) => (setFilters({ q: v || null }), clearSelection())} label="Search posts" placeholder="Search song or caption" />
        <FilterGroup label="Platform">
          {[null, ...POST_PLATFORMS].map((p) => (
            <FilterChip
              key={p ?? "all"}
              active={only === p}
              onClick={() => filterPlatform(p)}
              label={p ? PLATFORM_NAME[p] : "All"}
              dot={p ? PLATFORM_COLOR[p] : undefined}
              count={countIn(tab, p)}
            />
          ))}
        </FilterGroup>
      </FilterBar>
      {lists === null ? (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : list.length === 0 && (only || q) && lists[tab].length > 0 ? (
        <NoMatches what="posts" onClear={clearFilters} />
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {tab === "upcoming"
              ? "Nothing scheduled. Post videos from a batch's results wall or a video's page."
              : tab === "failed"
                ? "Nothing failed."
                : "Nothing posted yet."}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {editable.length > 0 && (
            <div
              className={cn(
                "sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card/95 px-2.5 py-1.5 text-sm shadow-sm backdrop-blur",
                selected.length > 0 && "border-primary",
              )}
            >
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = selected.length > 0 && !allOn;
                  }}
                  onChange={() => setPicked(allOn ? new Set() : new Set(editable.map((p) => p.id)))}
                  className="size-4 accent-primary"
                />
                {selected.length ? `${selected.length} selected` : "Select all"}
              </label>
              {selected.length > 0 ? (
                <span className="ml-auto flex flex-wrap items-center gap-1">
                  {tab === "failed" && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={retry}>
                      <RotateCcw aria-hidden /> Try again
                    </Button>
                  )}
                  {selectedPlatforms.length === 1 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setCaptionFor({ platform: selectedPlatforms[0], posts: selected, label: `${selected.length} selected` })}
                    >
                      <Pencil aria-hidden /> Edit {selectedPlatforms[0] === "youtube" ? "description" : "caption"}
                    </Button>
                  )}
                  <Button size="sm" disabled={busy} onClick={() => setDialog("dates")}>
                    <CalendarClock aria-hidden /> Change dates
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDialog("remove")}>
                    <Trash2 aria-hidden /> Remove
                  </Button>
                  <Button size="icon" variant="ghost" className="size-8" aria-label="Clear selection" title="Clear selection" onClick={clearSelection}>
                    <X aria-hidden />
                  </Button>
                </span>
              ) : (
                <span className="ml-auto text-xs text-muted-foreground">Tick posts to change them together. Shift-click selects a range.</span>
              )}
            </div>
          )}
          {groups.map((g) => {
            const label = groupLabel(g);
            const firstVideo = g.platforms[0]?.posts.find((p) => p.videoId)?.videoId;
            return (
              <section key={g.key} className="flex flex-col gap-2 rounded-xl border bg-card p-3" aria-label={label}>
                <div className="flex flex-wrap items-center gap-2">
                  {groupBox(g.platforms.flatMap((pg) => pg.posts), label)}
                  <h2 className="min-w-0 truncate font-semibold">
                    {g.key !== "none" && firstVideo ? (
                      <Link href={g.mode === "batch" ? `/batches/${g.key}` : `/videos/${firstVideo}`} className="hover:underline">
                        {label}
                      </Link>
                    ) : (
                      label
                    )}
                  </h2>
                  <span className="text-sm text-muted-foreground">
                    {g.count} post{g.count === 1 ? "" : "s"}
                  </span>
                </div>
                {g.platforms.map((pg) => {
                  const changeable = pg.posts.filter(isEditable);
                  const pgLabel = `${label} on ${PLATFORM_NAME[pg.platform]}`;
                  return (
                    <div key={pg.platform} className="flex flex-col gap-1.5 border-t pt-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        {groupBox(pg.posts, pgLabel)}
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span className="size-2.5 rounded-full" style={{ background: PLATFORM_COLOR[pg.platform] }} aria-hidden />
                          {PLATFORM_NAME[pg.platform]}
                        </span>
                        <span className="text-muted-foreground">{pg.posts.length}</span>
                        {changeable.length > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="ml-auto"
                            disabled={busy}
                            onClick={() => setCaptionFor({ platform: pg.platform, posts: changeable, label })}
                          >
                            <Pencil aria-hidden /> Edit {pg.platform === "youtube" ? "title and description" : "caption"}
                            {changeable.length > 1 ? ` (${changeable.length})` : ""}
                          </Button>
                        )}
                      </div>
                      {pg.posts.map((p) => {
                        const i = list.indexOf(p);
                        return (
                          <PostItem
                            key={p.id}
                            post={p}
                            showVideo
                            showText
                            onChanged={load}
                            selected={picked.has(p.id)}
                            onSelect={canSelect ? (on, shift) => pick(i, on, shift) : undefined}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
      {captionFor && (
        <BulkCaptionDialog
          platform={captionFor.platform}
          posts={captionFor.posts}
          label={captionFor.label}
          onClose={() => setCaptionFor(null)}
          onSaved={(changed, skipped) =>
            done(`${PLATFORM_NAME[captionFor.platform]} ${captionFor.platform === "youtube" ? "description" : "caption"} saved on ${changed} post${changed === 1 ? "" : "s"}`, skippedNote(skipped))
          }
        />
      )}
      {dialog === "dates" && selected.length > 0 && (
        <BulkDatesDialog
          posts={selected}
          onClose={() => setDialog(null)}
          onSaved={(moved, skipped) => done(`${moved} post${moved === 1 ? "" : "s"} moved`, skippedNote(skipped))}
        />
      )}
      {dialog === "remove" && (
        <Dialog open onClose={() => setDialog(null)} title={`Remove ${selected.length} post${selected.length === 1 ? "" : "s"}?`}>
          <p className="text-sm text-muted-foreground">
            The videos stay; they just won&apos;t be posted at these times. If you only got the dates wrong, change the dates instead.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Keep them
            </Button>
            <Button variant="outline" onClick={() => setDialog("dates")}>
              <CalendarClock aria-hidden /> Change dates instead
            </Button>
            <Button variant="destructive" disabled={busy} onClick={remove}>
              Remove {selected.length}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
