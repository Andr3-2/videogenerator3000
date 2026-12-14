"use client";

import { CalendarClock, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Segmented, CheckField } from "@/components/captions/controls";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { PlatformId } from "@/lib/platforms";
import { CAPTION_LIMITS, EVERY_DAYS, everyLabel, localDate, PLATFORM_COLOR, PLATFORM_NAME, POST_PLATFORMS, scheduleTimes, type PostingDefaults } from "@/lib/posting";
import { cn } from "@/lib/utils";
import { refreshStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { Select } from "@/components/ui/select";
import { hasLimit, LimitWarning, useChannelPosts } from "./limit-warning";

export type PostableVideo = { id: string; index: number };
type Settings = { band: { id: string; name: string; postText: string | null } | null; key: string | null; defaults: PostingDefaults };
type Existing = { platform: PlatformId; scheduledAt: string };

const when = (d: Date) => d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Post some videos: which platforms, now or on a rhythm per platform, and the text for each platform. */
export function PostDialog({
  videos,
  songTitle,
  onClose,
  onPosted,
}: {
  videos: PostableVideo[];
  songTitle: string | null;
  onClose: () => void;
  onPosted: (count: number) => void;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [existing, setExisting] = useState<Existing[]>([]);
  const [on, setOn] = useState<Record<PlatformId, boolean>>({ instagram: false, youtube: false, tiktok: false });
  const [mode, setMode] = useState<"schedule" | "now">("schedule");
  const [start, setStart] = useState(() => localDate(new Date()));
  const [rhythm, setRhythm] = useState<Record<PlatformId, { everyDays: number; time: string }> | null>(null);
  const [afterExisting, setAfterExisting] = useState(true);
  const [captions, setCaptions] = useState<Record<PlatformId, string>>({ instagram: "", youtube: "", tiktok: "" });
  const [title, setTitle] = useState(songTitle ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sorted = [...videos].sort((a, b) => a.index - b.index);

  useEffect(() => {
    (async () => {
      // The videos' own band: its channels, rhythm and remembered captions, and its other scheduled posts.
      const s: Settings = await fetch(`/api/settings/buffer?video=${videos[0]?.id ?? ""}`).then((r) => r.json());
      const e = await fetch(`/api/posts?status=scheduled${s.band ? `&band=${s.band.id}` : ""}`).then((r) => r.json());
      setSettings(s);
      setExisting(e);
      const d = s.defaults;
      setOn({
        instagram: Boolean(d.instagram.channelId && d.instagram.on),
        youtube: Boolean(d.youtube.channelId && d.youtube.on),
        tiktok: Boolean(d.tiktok.channelId && d.tiktok.on),
      });
      setRhythm({
        instagram: { everyDays: d.instagram.everyDays, time: d.instagram.time },
        youtube: { everyDays: d.youtube.everyDays, time: d.youtube.time },
        tiktok: { everyDays: d.tiktok.everyDays, time: d.tiktok.time },
      });
      // The caption last used on each platform, or else the song title with the band's default post text under it.
      const fresh = [songTitle, s.band?.postText].filter(Boolean).join("\n\n");
      setCaptions({ instagram: d.instagram.caption || fresh, youtube: d.youtube.caption || fresh, tiktok: d.tiktok.caption || fresh });
    })();
    // Loaded once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const available = settings ? POST_PLATFORMS.filter((p) => settings.defaults[p].channelId) : [];
  const chosen = available.filter((p) => on[p]);

  // The last post already scheduled on each platform: new ones can continue after it.
  const lastScheduled: Partial<Record<PlatformId, Date>> = {};
  for (const e of existing) {
    const t = new Date(e.scheduledAt);
    if (!lastScheduled[e.platform] || t > lastScheduled[e.platform]!) lastScheduled[e.platform] = t;
  }

  // The time of every post, per platform, in video order.
  const plan: Partial<Record<PlatformId, Date[]>> = {};
  for (const p of rhythm ? chosen : []) {
    if (mode === "now") {
      plan[p] = sorted.map(() => new Date());
      continue;
    }
    const r = rhythm![p];
    let from = start;
    const last = lastScheduled[p];
    if (afterExisting && last) {
      const next = new Date(last);
      next.setDate(next.getDate() + r.everyDays);
      if (localDate(next) > from) from = localDate(next);
    }
    plan[p] = scheduleTimes(sorted.length, from, r.time, r.everyDays);
  }

  // The channels' daily limit: the band's posts so far, with these new ones.
  const channelPosts = useChannelPosts(settings?.band?.id, settings !== null && chosen.some(hasLimit));
  const newPosts = chosen.flatMap((p) => (plan[p] ?? []).map((at, i) => ({ id: `new-${p}-${i}`, platform: p, at })));

  const count = chosen.length * sorted.length;
  const tooLong = chosen.some((p) => captions[p].length > CAPTION_LIMITS[p]);
  const needsTitle = chosen.includes("youtube") && !title.trim();

  async function submit() {
    setBusy(true);
    setError(null);
    const items = chosen.flatMap((p) => sorted.map((v, i) => ({ videoId: v.id, platform: p, scheduledAt: plan[p]![i].toISOString() })));
    const res = await fetch("/api/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, captions: Object.fromEntries(chosen.map((p) => [p, captions[p]])), youtubeTitle: title.trim() || undefined }),
    });
    setBusy(false);
    const data = await res.json().catch(() => null);
    if (!res.ok) return setError(data?.error ?? "Couldn't schedule the posts.");
    const n = data.created as number;
    toast({
      title: `${n} post${n === 1 ? "" : "s"} scheduled`,
      description: chosen.map((p) => PLATFORM_NAME[p]).join(", "),
      action: { label: "Open the calendar", href: "/calendar" },
    });
    refreshStatus();
    onPosted(n);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={sorted.length === 1 ? `Post video ${sorted[0].index}` : `Post ${sorted.length} videos`}
      className="w-[min(52rem,calc(100vw-2rem))]"
    >
      {!settings ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden /> Loading your Buffer channels…
        </p>
      ) : !settings.key || available.length === 0 ? (
        <div className="flex flex-col items-start gap-3 text-sm">
          <p>
            {!settings.key
              ? "Add your Buffer API key in Settings first."
              : "Buffer has no Instagram, YouTube or TikTok channel yet. Connect them in Buffer, then refresh the channels in Settings."}
          </p>
          <Link href="/settings" className={buttonVariants()}>
            Open Settings
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Platforms */}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Platforms">
            {POST_PLATFORMS.map((p) => {
              const can = available.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on[p]}
                  disabled={!can}
                  title={can ? undefined : `No ${PLATFORM_NAME[p]} channel in Buffer`}
                  onClick={() => setOn({ ...on, [p]: !on[p] })}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium disabled:opacity-40",
                    on[p] ? "text-white" : "hover:bg-secondary",
                  )}
                  style={on[p] ? { background: PLATFORM_COLOR[p], borderColor: PLATFORM_COLOR[p] } : undefined}
                >
                  <span className="size-2.5 rounded-full border border-white/60" style={{ background: PLATFORM_COLOR[p] }} aria-hidden /> {PLATFORM_NAME[p]}
                </button>
              );
            })}
          </div>

          {chosen.length > 0 && (
            <>
              <Segmented
                label="When"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "schedule", label: "Schedule" },
                  { value: "now", label: "Post now" },
                ]}
              />

              {mode === "schedule" && rhythm && (
                <div className="flex flex-col gap-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-end gap-4">
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-medium">Start</span>
                      <input
                        type="date"
                        value={start}
                        min={localDate(new Date())}
                        onChange={(e) => e.target.value && setStart(e.target.value)}
                        className="h-9 rounded-md border bg-card px-2"
                      />
                    </label>
                    {chosen.some((p) => lastScheduled[p]) && (
                      <CheckField label="Continue after posts already scheduled" checked={afterExisting} onChange={setAfterExisting} />
                    )}
                  </div>
                  {chosen.map((p) => (
                    <div key={p} className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="inline-flex w-24 items-center gap-2 font-medium">
                        <span className="size-2.5 rounded-full" style={{ background: PLATFORM_COLOR[p] }} aria-hidden /> {PLATFORM_NAME[p]}
                      </span>
                      <Select<number>
                        aria-label={`${PLATFORM_NAME[p]} rhythm`}
                        value={rhythm[p].everyDays}
                        onChange={(everyDays) => setRhythm({ ...rhythm, [p]: { ...rhythm[p], everyDays } })}
                        options={EVERY_DAYS.map((n) => ({ value: n, label: everyLabel(n) }))}
                      />
                      <span className="text-muted-foreground">at</span>
                      <input
                        type="time"
                        aria-label={`${PLATFORM_NAME[p]} time`}
                        value={rhythm[p].time}
                        onChange={(e) => e.target.value && setRhythm({ ...rhythm, [p]: { ...rhythm[p], time: e.target.value } })}
                        className="h-9 rounded-md border bg-card px-2 tabular-nums"
                      />
                      <span className="text-xs text-muted-foreground">
                        {plan[p]?.length ? `${when(plan[p]![0])}${plan[p]!.length > 1 ? ` → ${when(plan[p]![plan[p]!.length - 1])}` : ""}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Text */}
              <div className="grid gap-3 md:grid-cols-2">
                {chosen.includes("youtube") && (
                  <label className="flex flex-col gap-1 text-sm md:col-span-2">
                    <span className="flex justify-between font-medium">
                      YouTube title <span className="font-normal tabular-nums text-muted-foreground">{title.length}/100</span>
                    </span>
                    <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="The title shown on the Short" />
                  </label>
                )}
                {chosen.map((p) => (
                  <label key={p} className="flex flex-col gap-1 text-sm">
                    <span className="flex justify-between font-medium">
                      {PLATFORM_NAME[p]} {p === "youtube" ? "description" : "caption"}
                      <span className={cn("font-normal tabular-nums", captions[p].length > CAPTION_LIMITS[p] ? "text-red-700" : "text-muted-foreground")}>
                        {captions[p].length}/{CAPTION_LIMITS[p]}
                      </span>
                    </span>
                    <textarea
                      value={captions[p]}
                      onChange={(e) => setCaptions({ ...captions, [p]: e.target.value })}
                      rows={3}
                      placeholder="Text and #hashtags"
                      className="rounded-md border bg-card px-3 py-2"
                    />
                  </label>
                ))}
              </div>

              {/* What will happen */}
              <details className="rounded-lg border p-3 text-sm" open={count <= 12}>
                <summary className="cursor-pointer font-medium">
                  {count} post{count === 1 ? "" : "s"}: {sorted.length} video{sorted.length === 1 ? "" : "s"} × {chosen.map((p) => PLATFORM_NAME[p]).join(", ")}
                </summary>
                <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                  {chosen.flatMap((p) =>
                    sorted.map((v, i) => (
                      <li key={`${p}-${v.id}`} className="flex items-center gap-2 tabular-nums">
                        <span className="size-2 shrink-0 rounded-full" style={{ background: PLATFORM_COLOR[p] }} aria-hidden />
                        <span className="w-20 text-muted-foreground">Video {v.index}</span>
                        {mode === "now" ? "now" : plan[p]?.[i] ? when(plan[p]![i]) : ""}
                      </li>
                    )),
                  )}
                </ul>
              </details>
            </>
          )}

          {chosen.length > 0 && <LimitWarning others={channelPosts} changed={newPosts} />}
          <p className="text-xs text-muted-foreground">
            The app hands each post to Buffer at its time, so this PC and the app need to be running then. A post that couldn&apos;t go out within 12 hours is
            marked missed, and you can pick a new time on the calendar.
          </p>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy || count === 0 || tooLong || needsTitle}>
              {mode === "now" ? <Send aria-hidden /> : <CalendarClock aria-hidden />}{" "}
              {busy ? "Saving…" : mode === "now" ? `Post ${count} now` : `Schedule ${count} post${count === 1 ? "" : "s"}`}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
