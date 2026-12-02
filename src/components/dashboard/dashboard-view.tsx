"use client";

import { ExternalLink, RefreshCw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Segmented } from "@/components/captions/controls";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import type { PostMetrics } from "@/db/schema";
import type { PlatformId } from "@/lib/platforms";
import { PLATFORM_COLOR } from "@/lib/posting";
import { cn } from "@/lib/utils";

type Period = "7" | "30" | "all";
type Sort = "audience" | "likes" | "recent";
type MetricKey = keyof PostMetrics;
type Data = {
  lastSync: {
    at: string;
    posts: number;
    withNumbers: number;
    waiting?: number;
    refreshedAt?: string | null;
    error?: string;
    types: Record<string, string[]>;
  } | null;
  totals: {
    audience: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    audienceBy: Record<PlatformId, number | null>;
    videos: number;
    posts: number;
    platformsUsed: number;
  };
  platforms: Record<PlatformId, { posts: number; metrics: Record<MetricKey, number | null>; weeks: number[] }>;
  videos: {
    videoId: string | null;
    title: string;
    songTitle: string | null;
    style: string | null;
    postedAt: string;
    syncing: boolean;
    platforms: Partial<Record<PlatformId, { metrics: PostMetrics | null; posts: { metrics: PostMetrics | null; publicUrl: string | null; sentAt: string }[] }>>;
    audience: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  }[];
};

/** "—" when there's no number (not posted there, or not reported yet); 12.8k above 10,000. */
const fmt = (n: number | null | undefined) => (n == null ? "—" : n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString("en-US"));

// The platform's own analytics, for what Buffer doesn't pass on (watch time, traffic sources, audience).
// They open for whichever account is signed in in the browser. "UC" makes YouTube Studio pick the signed-in channel.
const ANALYTICS: Partial<Record<PlatformId, { label: string; href: string }>> = {
  youtube: { label: "YouTube Analytics", href: "https://studio.youtube.com/channel/UC/analytics/tab-overview/period-default" },
  tiktok: { label: "TikTok Analytics", href: "https://www.tiktok.com/tiktokstudio/analytics" },
};

// What each platform reports through Buffer (see .claude/docs/05-buffer-metrics.md).
const CARDS: { id: PlatformId; name: string; audience: string; metrics: [MetricKey, string][] }[] = [
  {
    id: "instagram",
    name: "Instagram Reels",
    audience: "Reach",
    metrics: [
      ["reach", "Reach"],
      ["impressions", "Impressions"],
      ["likes", "Likes"],
      ["comments", "Comments"],
      ["saves", "Saves"],
      ["follows", "Follows"],
    ],
  },
  {
    id: "tiktok",
    name: "TikTok",
    audience: "Views",
    metrics: [
      ["views", "Views"],
      ["reach", "Reach"],
      ["likes", "Likes"],
      ["comments", "Comments"],
      ["shares", "Shares"],
    ],
  },
  {
    id: "youtube",
    name: "YouTube Shorts",
    audience: "Views",
    metrics: [
      ["views", "Views"],
      ["likes", "Likes"],
      ["comments", "Comments"],
    ],
  },
];
const DETAIL: Record<PlatformId, [MetricKey, string][]> = {
  instagram: [
    ["reach", "Reach"],
    ["impressions", "impressions"],
    ["likes", "likes"],
    ["comments", "comments"],
    ["shares", "shares"],
    ["saves", "saves"],
    ["follows", "follows"],
  ],
  tiktok: [
    ["views", "Views"],
    ["reach", "reach"],
    ["likes", "likes"],
    ["comments", "comments"],
    ["shares", "shares"],
  ],
  youtube: [
    ["views", "Views"],
    ["likes", "likes"],
    ["comments", "comments"],
  ],
};
const NAME: Record<PlatformId, string> = { instagram: "Instagram Reels", tiktok: "TikTok", youtube: "YouTube Shorts" };

/** Numbers per video and platform, from Buffer, saved daily on this PC. */
export function DashboardView() {
  const [period, setPeriod] = useState<Period>("30");
  const [sort, setSort] = useState<Sort>("audience");
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let current = true;
    fetch(`/api/dashboard?period=${period}`)
      .then((r) => r.json())
      .then((d) => current && setData(d));
    return () => {
      current = false;
    };
  }, [period, tick]);

  async function syncNow() {
    setSyncing(true);
    const r = await fetch("/api/dashboard/sync", { method: "POST" })
      .then((x) => x.json())
      .catch(() => null);
    setSyncing(false);
    if (!r || r.error) toast({ title: "Sync failed", description: r?.error ?? "The app didn't answer.", variant: "error" });
    else if (r.skipped) toast({ title: "Already synced in the last 5 minutes", variant: "info" });
    else
      toast({
        title: "Numbers synced",
        description: `${r.withNumbers} of ${r.posts} posts have numbers${r.waiting ? `, ${r.waiting} waiting for Buffer` : ""}.`,
      });
    setTick((n) => n + 1);
  }

  const rows = [...(data?.videos ?? [])].sort((a, b) =>
    sort === "recent" ? b.postedAt.localeCompare(a.postedAt) : sort === "likes" ? (b.likes ?? -1) - (a.likes ?? -1) : (b.audience ?? -1) - (a.audience ?? -1),
  );
  const t = data?.totals;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            From Buffer, saved daily on your PC
            {data?.lastSync
              ? ` · last update ${new Date(data.lastSync.at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}`
              : " · not synced yet"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-72">
            <Segmented
              label="Period"
              value={period}
              onChange={setPeriod}
              options={[
                { value: "7", label: "7 days" },
                { value: "30", label: "30 days" },
                { value: "all", label: "All time" },
              ]}
            />
          </div>
          <Button onClick={syncNow} disabled={syncing} className="self-end">
            {syncing ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />} Sync now
          </Button>
        </div>
      </div>

      {data?.lastSync?.error && (
        <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> The last sync failed: {data.lastSync.error}
        </p>
      )}

      {!!data?.lastSync?.waiting && !data.lastSync.error && (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">
          Buffer hasn&apos;t fetched numbers for {data.lastSync.waiting} post{data.lastSync.waiting === 1 ? "" : "s"} yet. It refreshes them about once a day,
          and TikTok can take up to 2 days; until then they show &ldquo;…&rdquo;.
          {data.lastSync.refreshedAt &&
            ` Buffer's last refresh: ${new Date(data.lastSync.refreshedAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`}
        </p>
      )}

      {!data ? (
        <div className="flex flex-col gap-3" role="status" aria-label="Loading">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-[5.5rem] rounded-xl" />
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-64 rounded-xl" />
            ))}
          </div>
        </div>
      ) : t!.posts === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed p-8 text-sm">
          <p className="font-medium">Nothing posted {period === "all" ? "yet" : "in this period"}.</p>
          <p className="text-muted-foreground">
            Post videos from a batch&apos;s results wall or a video page; their numbers show here once Buffer has them (up to a day after posting).{" "}
            <Link href="/posts" className="underline">
              See your posts
            </Link>
          </p>
        </div>
      ) : (
        <>
          {/* Totals */}
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Kpi
              label="Audience"
              value={t!.audience}
              split={`IG ${fmt(t!.audienceBy.instagram)} · TikTok ${fmt(t!.audienceBy.tiktok)} · YT ${fmt(t!.audienceBy.youtube)}`}
            />
            <Kpi label="Likes" value={t!.likes} split="All platforms" />
            <Kpi label="Comments" value={t!.comments} split="All platforms" />
            <Kpi label="Shares" value={t!.shares} split="Instagram and TikTok" />
            <Kpi
              label="Videos posted"
              value={t!.videos}
              split={`${t!.posts} post${t!.posts === 1 ? "" : "s"} across ${t!.platformsUsed} platform${t!.platformsUsed === 1 ? "" : "s"}`}
            />
          </dl>

          <Insights videos={data.videos} />

          {/* Platforms */}
          <div className="grid gap-3 md:grid-cols-3">
            {CARDS.map((c) => {
              const p = data.platforms[c.id];
              return (
                <section key={c.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4" aria-label={c.name}>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="flex items-center gap-2 font-semibold">
                      <span className="size-2.5 rounded-full" style={{ background: PLATFORM_COLOR[c.id] }} aria-hidden /> {c.name}
                    </h2>
                    <span className="text-sm text-muted-foreground">
                      {p.posts} post{p.posts === 1 ? "" : "s"}
                    </span>
                  </div>
                  <dl className="grid grid-cols-3 gap-x-3 gap-y-2">
                    {c.metrics.map(([k, label]) => (
                      <div key={k}>
                        <dt className="text-xs text-muted-foreground">{label}</dt>
                        <dd className="text-lg font-semibold tabular-nums">{fmt(p.metrics[k])}</dd>
                      </div>
                    ))}
                  </dl>
                  <WeekBars weeks={p.weeks} color={PLATFORM_COLOR[c.id]} label={c.audience} />
                  {ANALYTICS[c.id] && (
                    <a
                      href={ANALYTICS[c.id]!.href}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-auto inline-flex items-center gap-1 self-start text-sm underline underline-offset-2 hover:text-foreground"
                      title="Opens for the account signed in in this browser"
                    >
                      Open {ANALYTICS[c.id]!.label} <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  )}
                </section>
              );
            })}
          </div>

          {/* Per video */}
          <section className="flex flex-col gap-3" aria-label="Per video">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-lg font-semibold">Per video</h2>
              <div className="w-72">
                <Segmented
                  label="Sort by"
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: "audience", label: "Audience" },
                    { value: "likes", label: "Likes" },
                    { value: "recent", label: "Newest" },
                  ]}
                />
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="border-b bg-secondary/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Video</th>
                    <th className="px-3 py-2 text-right font-medium">Instagram reach</th>
                    <th className="px-3 py-2 text-right font-medium">TikTok views</th>
                    <th className="px-3 py-2 text-right font-medium">YouTube views</th>
                    <th className="px-3 py-2 text-right font-medium">Likes</th>
                    <th className="px-3 py-2 text-right font-medium">Comments</th>
                    <th className="px-3 py-2 text-right font-medium">Shares</th>
                    <th className="px-3 py-2">
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((v) => {
                    const key = v.videoId ?? v.postedAt;
                    const isOpen = open === key;
                    // "—": not posted there; "…": posted, but that platform hasn't reported the number yet.
                    // Every row was posted somewhere, so a missing total means "not reported yet".
                    const total = (n: number | null) =>
                      n == null ? (
                        <span title="Not reported yet" className="text-muted-foreground">
                          …
                        </span>
                      ) : (
                        fmt(n)
                      );
                    const cell = (p: PlatformId) => {
                      if (!v.platforms[p]) return "—";
                      const m = v.platforms[p]!.metrics;
                      const n = p === "instagram" ? m?.reach : (m?.views ?? m?.reach);
                      return n == null ? (
                        <span title="Not reported yet" className="text-muted-foreground">
                          …
                        </span>
                      ) : (
                        fmt(n)
                      );
                    };
                    return [
                      <tr key={key} className="border-b last:border-b-0">
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col">
                            {v.videoId ? (
                              <Link href={`/videos/${v.videoId}`} className="font-medium hover:underline">
                                {v.title}
                              </Link>
                            ) : (
                              <span className="font-medium">{v.title}</span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              {[v.songTitle, v.style, `posted ${new Date(v.postedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            {v.syncing && <span className="text-xs text-sky-700">Posted recently: numbers still syncing (Buffer updates daily)</span>}
                          </div>
                        </td>
                        <td className="px-3 text-right tabular-nums">{cell("instagram")}</td>
                        <td className="px-3 text-right tabular-nums">{cell("tiktok")}</td>
                        <td className="px-3 text-right tabular-nums">{cell("youtube")}</td>
                        <td className="px-3 text-right tabular-nums">{total(v.likes)}</td>
                        <td className="px-3 text-right tabular-nums">{total(v.comments)}</td>
                        <td className="px-3 text-right tabular-nums">{total(v.shares)}</td>
                        <td className="px-3 text-right">
                          <Button size="sm" variant="ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
                            {isOpen ? "Hide" : "Details"}
                          </Button>
                        </td>
                      </tr>,
                      isOpen && (
                        <tr key={`${key}-d`} className="border-b bg-secondary/30 last:border-b-0">
                          <td colSpan={8} className="px-3 py-2.5">
                            <ul className="flex flex-col gap-1.5">
                              {(Object.keys(v.platforms) as PlatformId[]).flatMap((p) =>
                                v.platforms[p]!.posts.map((post, i, all) => (
                                  <li key={`${p}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className="inline-flex w-36 items-center gap-1.5 font-medium">
                                      <span className="size-2 rounded-full" style={{ background: PLATFORM_COLOR[p] }} aria-hidden /> {NAME[p]}
                                    </span>
                                    <span className="tabular-nums text-muted-foreground">
                                      {all.length > 1 && `${new Date(post.sentAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: `}
                                      {post.metrics ? DETAIL[p].map(([k, label]) => `${label} ${fmt(post.metrics![k])}`).join(" · ") : "No numbers yet"}
                                    </span>
                                    {post.publicUrl && (
                                      <a
                                        href={post.publicUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="ml-auto inline-flex items-center gap-1 text-xs underline"
                                      >
                                        Open post <ExternalLink className="size-3" aria-hidden />
                                      </a>
                                    )}
                                  </li>
                                )),
                              )}
                            </ul>
                          </td>
                        </tr>
                      ),
                    ];
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Audience is views on YouTube and TikTok and reach on Instagram, because that is what each platform reports through Buffer. &ldquo;—&rdquo; means
              the video wasn&apos;t posted there (or the platform doesn&apos;t report that number); &ldquo;…&rdquo; means it was posted and the numbers
              aren&apos;t in yet. Periods count the posts sent in them, with each post&apos;s latest numbers.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, split }: { label: string; value: number | null; split: string }) {
  return (
    <div className="flex animate-rise-in flex-col gap-0.5 rounded-xl border bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">
        <CountUp value={value} />
      </dd>
      <dd className="truncate text-xs text-muted-foreground" title={split}>
        {split}
      </dd>
    </div>
  );
}

/** Audience of the posts sent each of the last 4 weeks; this week in full colour. Hover a bar for its number. */
function WeekBars({ weeks, color, label }: { weeks: number[]; color: string; label: string }) {
  const max = Math.max(...weeks, 1);
  const names = ["3 weeks ago", "2 weeks ago", "Last week", "This week"];
  return (
    <figure className="flex flex-col gap-1">
      <div
        className="flex h-16 items-end justify-around gap-0.5 border-b"
        role="img"
        aria-label={`${label} per week, last 4 weeks: ${weeks.map((w, i) => `${names[i]} ${fmt(w)}`).join(", ")}`}
      >
        {weeks.map((w, i) => (
          <div key={i} className="group relative flex h-full w-7 items-end" title={`${names[i]}: ${fmt(w)}`}>
            <div
              className={cn("grow-bar w-full rounded-t-[4px]", w === 0 && "h-px")}
              style={{ height: w ? `${Math.max(4, (w / max) * 100)}%` : undefined, background: color, opacity: i === 3 ? 1 : 0.35 }}
            />
            <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background group-hover:block">
              {fmt(w)}
            </span>
          </div>
        ))}
      </div>
      <figcaption className="text-xs text-muted-foreground">{label} per week, last 4 weeks</figcaption>
    </figure>
  );
}

/** A number that counts up to its new value (0.6 s), e.g. when the period changes. Instant with reduced motion. */
function CountUp({ value }: { value: number | null }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (value == null) return;
    const start = from.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = reduce ? 1 : Math.min((now - t0) / 600, 1);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (value - start) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{fmt(value == null ? null : shown)}</>;
}

type VideoRow = Data["videos"][number];
type Pick = { name: string; avg: number; posts: number } | null;

/** The group with the best average audience per post, among groups with at least 2 posts that have numbers. */
function best(groups: Map<string, number[]>): Pick {
  let top: Pick = null;
  for (const [name, list] of groups) {
    if (list.length < 2) continue;
    const avg = list.reduce((a, b) => a + b, 0) / list.length;
    if (!top || avg > top.avg) top = { name, avg, posts: list.length };
  }
  return top;
}

const SLOTS = [
  { name: "Night (0–6 h)", from: 0 },
  { name: "Morning (6–12 h)", from: 6 },
  { name: "Afternoon (12–18 h)", from: 12 },
  { name: "Evening (18–24 h)", from: 18 },
];

/**
 * What works best in this period, by average audience per post: the song, the caption style, and the time of day
 * (your local time) and weekday posts went out. Shown once at least 3 posts have numbers.
 */
function Insights({ videos }: { videos: VideoRow[] }) {
  const songs = new Map<string, number[]>();
  const styles = new Map<string, number[]>();
  const slots = new Map<string, number[]>();
  const days = new Map<string, number[]>();
  let counted = 0;
  const push = (m: Map<string, number[]>, k: string | null, v: number) => k && m.set(k, [...(m.get(k) ?? []), v]);
  for (const v of videos) {
    for (const [p, on] of Object.entries(v.platforms) as [PlatformId, NonNullable<VideoRow["platforms"][PlatformId]>][]) {
      for (const post of on.posts) {
        const m = post.metrics;
        const a = p === "instagram" ? m?.reach : (m?.views ?? m?.reach);
        if (a == null) continue;
        counted++;
        push(songs, v.songTitle, a);
        push(styles, v.style, a);
        const d = new Date(post.sentAt);
        push(slots, SLOTS.findLast((s) => d.getHours() >= s.from)!.name, a);
        push(days, d.toLocaleDateString(undefined, { weekday: "long" }), a);
      }
    }
  }
  if (counted < 3) return null;
  const items = [
    { label: "Best song", pick: best(songs) },
    { label: "Best caption style", pick: best(styles) },
    { label: "Best time to post", pick: best(slots), extra: best(days) },
  ];
  return (
    <section aria-label="What works best" className="grid gap-3 md:grid-cols-3">
      {items.map(({ label, pick, extra }) => (
        <div key={label} className="flex animate-rise-in flex-col gap-1 rounded-xl border bg-card px-4 py-3">
          <span className="text-xs text-muted-foreground">{label}</span>
          {pick ? (
            <>
              <span className="truncate font-semibold" title={pick.name}>
                {pick.name}
                {extra ? ` · ${extra.name}s` : ""}
              </span>
              <span className="text-xs text-muted-foreground">
                {fmt(Math.round(pick.avg))} audience per post on average ({pick.posts} posts)
              </span>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">Needs at least 2 posts with numbers in a group to compare.</span>
          )}
        </div>
      ))}
    </section>
  );
}
