"use client";

import { CalendarClock, RotateCcw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { PostItem, type PostRow } from "./post-items";
import { BulkDatesDialog } from "./bulk-dates";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { refreshStatus } from "@/components/shell/status";

type Tab = "upcoming" | "failed" | "sent";
const TABS: { value: Tab; label: string; query: string }[] = [
  { value: "upcoming", label: "Upcoming", query: "status=scheduled&status=sending" },
  { value: "failed", label: "Failed", query: "status=failed" },
  { value: "sent", label: "Posted", query: "status=sent" },
];

/** Every post as a list: what's coming up, what failed (to retry or move), and what's been posted. */
export function PostsView() {
  const [tab, setTab] = useState<Tab>("upcoming");
  const [lists, setLists] = useState<Record<Tab, PostRow[]> | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"dates" | "remove" | null>(null);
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

  const list = lists?.[tab] ?? [];
  const editable = list.filter((p) => p.status === "scheduled" || p.status === "failed");
  // Only what's still on screen and can change counts (a post may have gone to Buffer since it was ticked).
  const selected = editable.filter((p) => picked.has(p.id));
  const allOn = editable.length > 0 && selected.length === editable.length;

  function switchTab(t: Tab) {
    setTab(t);
    setPicked(new Set());
    setAnchor(null);
  }
  function pick(index: number, on: boolean, shift: boolean) {
    const next = new Set(picked);
    const [from, to] = shift && anchor !== null ? [Math.min(anchor, index), Math.max(anchor, index)] : [index, index];
    for (const p of list.slice(from, to + 1)) {
      if (p.status !== "scheduled" && p.status !== "failed") continue;
      if (on) next.add(p.id);
      else next.delete(p.id);
    }
    setPicked(next);
    setAnchor(index);
  }
  function done(title: string, description?: string) {
    toast({ title, description });
    setDialog(null);
    setPicked(new Set());
    setAnchor(null);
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
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Posts</h1>
        <Link href="/calendar" className="text-sm underline">
          See them on the calendar
        </Link>
      </div>
      <div role="tablist" className="flex gap-1 border-b">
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
            {lists ? ` (${lists[t.value].length})` : ""}
          </button>
        ))}
      </div>
      {lists === null ? (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {tab === "upcoming"
            ? "Nothing scheduled. Post videos from a batch's results wall or a video's page."
            : tab === "failed"
              ? "Nothing failed."
              : "Nothing posted yet."}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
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
                  <Button size="sm" disabled={busy} onClick={() => setDialog("dates")}>
                    <CalendarClock aria-hidden /> Change dates
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDialog("remove")}>
                    <Trash2 aria-hidden /> Remove
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label="Clear selection"
                    title="Clear selection"
                    onClick={() => setPicked(new Set())}
                  >
                    <X aria-hidden />
                  </Button>
                </span>
              ) : (
                <span className="ml-auto text-xs text-muted-foreground">Tick posts to change their dates together. Shift-click selects a range.</span>
              )}
            </div>
          )}
          {list.map((p, i) => (
            <PostItem
              key={p.id}
              post={p}
              showVideo
              onChanged={load}
              selected={picked.has(p.id)}
              onSelect={tab === "sent" ? undefined : (on, shift) => pick(i, on, shift)}
            />
          ))}
        </div>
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
