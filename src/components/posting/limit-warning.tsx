"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { DAILY_LIMIT, LIMIT_WINDOW_MS, newlyOverLimit, type TimedPost } from "@/lib/channel-limit";
import { PLATFORM_NAME } from "@/lib/posting";
import type { PlatformId } from "@/lib/platforms";
import type { PostRow } from "./post-items";

/**
 * A band's posts that take a place in its channels' daily limit: scheduled, being sent, or sent in the last 24 hours.
 * `band` null is the current band. Nothing is fetched until `enabled`.
 */
export function useChannelPosts(band: string | null | undefined, enabled = true): TimedPost[] {
  const [posts, setPosts] = useState<TimedPost[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const from = new Date(Date.now() - LIMIT_WINDOW_MS).toISOString();
    fetch(`/api/posts?status=scheduled&status=sending&status=sent&from=${encodeURIComponent(from)}${band ? `&band=${band}` : ""}`)
      .then((r) => (r.ok ? (r.json() as Promise<PostRow[]>) : []))
      .then((rows) => live && setPosts(rows.map((p) => ({ id: p.id, platform: p.platform, at: new Date(p.sentAt ?? p.scheduledAt) }))))
      .catch(() => {}); // only a warning: without the list there's simply none
    return () => {
      live = false;
    };
  }, [band, enabled]);
  return posts;
}

const when = (d: Date) => d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Whether posts on this platform count against a daily limit, so a warning is worth fetching for. */
export const hasLimit = (platform: PlatformId) => DAILY_LIMIT[platform] !== undefined;

/**
 * Warns when the posts being scheduled or moved (`changed`, at their new times) would put posts over a channel's
 * daily limit (YouTube: 2 in 24 hours) among the band's `others`. Saving still works: the worker holds an extra post
 * until there's room, so it goes out later than planned.
 */
export function LimitWarning({ others, changed }: { others: TimedPost[]; changed: TimedPost[] }) {
  const over = newlyOverLimit(others, changed);
  if (!over.length) return null;
  const platforms = [...new Set(over.map((p) => p.platform))];
  return (
    <div role="status" className="flex gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex flex-col gap-1">
        {platforms.map((platform) => {
          const list = over.filter((p) => p.platform === platform);
          const name = PLATFORM_NAME[platform];
          return (
            <p key={platform}>
              {name} takes {DAILY_LIMIT[platform]} posts on a channel in 24 hours, so{" "}
              {list.length === 1 ? "the post at " : `${list.length} posts (`}
              <span className="font-medium tabular-nums">{list.map((p) => when(p.at)).join(" · ")}</span>
              {list.length === 1 ? " would wait" : ") would wait"} and go out later than planned, when there&apos;s room. Spread them out to keep your times.
            </p>
          );
        })}
      </div>
    </div>
  );
}
