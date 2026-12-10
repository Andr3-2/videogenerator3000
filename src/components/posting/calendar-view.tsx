"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PlatformId } from "@/lib/platforms";
import { localDate, PLATFORM_COLOR, PLATFORM_NAME, POST_PLATFORMS } from "@/lib/posting";
import { cn } from "@/lib/utils";
import { PostItem, type PostRow } from "./post-items";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterChip, FilterGroup } from "@/components/ui/filters";
import { useInBrowser } from "@/lib/use-in-browser";
import { useUrlFilters } from "@/lib/use-url-filters";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The 6 weeks shown for a month, Monday first. */
function gridDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

/** A month of posts: scheduled ones solid, posted ones faded, failed ones outlined in red. Click a day to manage it. */
export function CalendarView() {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [posts, setPosts] = useState<PostRow[] | null>(null);
  // ?platform=…: kept in the address, like every list's filters.
  const [filters, setFilters] = useUrlFilters(["platform"] as const);
  const only: PlatformId | null = POST_PLATFORMS.find((p) => p === filters.platform) ?? null;
  const setOnly = (p: PlatformId | null) => setFilters({ platform: p });
  const [day, setDay] = useState<string | null>(() => localDate(new Date()));
  // Dates are written in the browser's language: only once in the browser (the server would write them in English).
  const inBrowser = useInBrowser();
  const dateText = (d: Date, o: Intl.DateTimeFormatOptions) => (inBrowser ? d.toLocaleDateString(undefined, o) : "");
  const days = gridDays(month);
  const from = days[0].toISOString();
  const to = new Date(days[41].getFullYear(), days[41].getMonth(), days[41].getDate() + 1).toISOString();

  // Bumping `tick` reloads the month (after a change, and every 15 s while posts are on their way).
  const [tick, setTick] = useState(0);
  const load = () => setTick((n) => n + 1);
  useEffect(() => {
    let current = true;
    fetch(`/api/posts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => current && data && setPosts(data));
    return () => {
      current = false;
    };
  }, [from, to, tick]);
  const moving = posts?.some((p) => p.status === "sending" || p.status === "scheduled") ?? false;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, [moving]);

  const shown = (posts ?? []).filter((p) => !only || p.platform === only);
  const byDay = new Map<string, PostRow[]>();
  for (const p of shown) {
    const k = localDate(new Date(p.sentAt ?? p.scheduledAt));
    byDay.set(k, [...(byDay.get(k) ?? []), p]);
  }
  const today = localDate(new Date());
  const dayPosts = day ? (byDay.get(day) ?? []) : [];
  const counts = {
    scheduled: shown.filter((p) => p.status === "scheduled").length,
    sent: shown.filter((p) => p.status === "sent").length,
    failed: shown.filter((p) => p.status === "failed").length,
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {/* As wide as the longest month name of the year (all twelve stacked, the others invisible), so the arrows
              beside it stay put when the month changes. */}
          <h1 className="grid text-2xl font-bold tracking-tight tabular-nums">
            {Array.from({ length: 12 }, (_, m) => (
              <span key={m} aria-hidden={m !== month.getMonth()} className={cn("[grid-area:1/1]", m !== month.getMonth() && "invisible")}>
                {dateText(new Date(month.getFullYear(), m, 1), { month: "long", year: "numeric" }) || " "}
              </span>
            ))}
          </h1>
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
            <ChevronRight aria-hidden />
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              const d = new Date();
              setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
              setDay(localDate(d));
            }}
          >
            Today
          </Button>
        </div>
        <FilterGroup label="Platform">
          {[null, ...POST_PLATFORMS].map((p) => (
            <FilterChip
              key={p ?? "all"}
              active={only === p}
              onClick={() => setOnly(p)}
              label={p ? PLATFORM_NAME[p] : "All"}
              dot={p ? PLATFORM_COLOR[p] : undefined}
              count={posts ? posts.filter((x) => !p || x.platform === p).length : undefined}
            />
          ))}
        </FilterGroup>
      </div>
      <p className="text-sm text-muted-foreground">
        This view: {counts.scheduled} scheduled · {counts.sent} posted{counts.failed ? ` · ${counts.failed} failed` : ""}. Solid tags are scheduled, faded ones
        posted, and white ones with a ! failed.
      </p>

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-[560px] flex-[3_1_640px] overflow-hidden rounded-xl border bg-card">
          <div className="grid grid-cols-7 border-b bg-secondary/50 text-center text-xs font-medium text-muted-foreground">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const key = localDate(d);
              const list = byDay.get(key) ?? [];
              const inMonth = d.getMonth() === month.getMonth();
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDay(key)}
                  aria-pressed={day === key}
                  aria-label={`${dateText(d, { weekday: "long", day: "numeric", month: "long" })}: ${list.length} post${list.length === 1 ? "" : "s"}`}
                  className={cn(
                    "flex min-h-24 flex-col gap-1 border-b border-r p-1.5 text-left align-top hover:bg-secondary/50",
                    !inMonth && "bg-secondary/30 text-muted-foreground",
                    day === key && "ring-2 ring-inset ring-primary",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 place-items-center rounded-full text-xs tabular-nums",
                      key === today && "bg-primary font-semibold text-primary-foreground",
                    )}
                  >
                    {d.getDate()}
                  </span>
                  {list.slice(0, 4).map((p) => (
                    <span
                      key={p.id}
                      className={cn(
                        "flex items-center gap-1 truncate rounded px-1 py-0.5 text-[10px] font-medium tabular-nums",
                        p.status === "sent" && "opacity-50",
                        // Failed: white with a red edge and a "!", so it can't be mistaken for a scheduled tag.
                        p.status === "failed" && "border-2 border-red-600 bg-white",
                      )}
                      style={p.status === "failed" ? { color: PLATFORM_COLOR[p.platform] } : { background: PLATFORM_COLOR[p.platform], color: "white" }}
                    >
                      {p.status === "failed" && <span className="font-bold text-red-600">!</span>}
                      {new Date(p.sentAt ?? p.scheduledAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                      {p.videoIndex && p.mode === "batch" ? ` #${p.videoIndex}` : ""}
                    </span>
                  ))}
                  {list.length > 4 && <span className="text-[10px] text-muted-foreground">+{list.length - 4} more</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex min-w-[280px] flex-[1_1_300px] flex-col gap-2">
          <h2 className="font-semibold">
            {day ? dateText(new Date(`${day}T12:00:00`), { weekday: "long", day: "numeric", month: "long" }) || " " : "Pick a day"}
          </h2>
          {posts === null ? (
            <Skeleton className="h-[28rem] w-full rounded-xl" />
          ) : dayPosts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing on this day. Post videos from a batch&apos;s results wall or a video&apos;s page.</p>
          ) : (
            dayPosts.map((p) => <PostItem key={p.id} post={p} showVideo onChanged={load} />)
          )}
        </div>
      </div>
    </div>
  );
}
