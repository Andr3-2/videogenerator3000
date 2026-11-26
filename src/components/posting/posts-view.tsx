"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { PostItem, type PostRow } from "./post-items";
import { Skeleton } from "@/components/ui/skeleton";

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
            onClick={() => setTab(t.value)}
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
          {list.map((p) => (
            <PostItem key={p.id} post={p} showVideo onChanged={load} />
          ))}
        </div>
      )}
    </div>
  );
}
