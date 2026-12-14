"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { changeTimes, EVERY_DAYS, everyLabel, localDate, PLATFORM_COLOR, PLATFORM_NAME, type DateChange } from "@/lib/posting";
import { cn } from "@/lib/utils";
import { shortWhen, type PostRow } from "./post-items";
import { hasLimit, LimitWarning, useChannelPosts } from "./limit-warning";
import { Select } from "@/components/ui/select";

type Kind = DateChange["kind"];
const KINDS: { value: Kind; label: string; hint: string }[] = [
  { value: "shift", label: "Move them all", hint: "Every post moves by the same amount, earlier or later." },
  {
    value: "respace",
    label: "Spread them out again",
    hint: "Each platform's posts, in their current order, start again from a day and go out every few days.",
  },
  { value: "time", label: "Change the time of day", hint: "Each post keeps its day and gets a new time." },
];
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const num = (s: string) => (Number.isFinite(Number(s)) ? Math.trunc(Number(s)) : 0);

/** Change the dates of the selected posts in one go, with a preview of every new time before saving. */
export function BulkDatesDialog({ posts, onClose, onSaved }: { posts: PostRow[]; onClose: () => void; onSaved: (moved: number, skipped: number) => void }) {
  const first = useMemo(() => new Date(posts.reduce((a, p) => (p.scheduledAt < a ? p.scheduledAt : a), posts[0].scheduledAt)), [posts]);
  const [kind, setKind] = useState<Kind>("shift");
  const [days, setDays] = useState("1");
  const [hours, setHours] = useState("0");
  const [later, setLater] = useState(true);
  const [startDate, setStartDate] = useState(() => localDate(new Date(Math.max(first.getTime(), Date.now()))));
  const [time, setTime] = useState(() => hhmm(first));
  const [everyDays, setEveryDays] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change: DateChange | null =
    kind === "shift"
      ? { kind, days: (later ? 1 : -1) * num(days), hours: (later ? 1 : -1) * num(hours), minutes: 0 }
      : !/^\d{2}:\d{2}$/.test(time)
        ? null
        : kind === "time"
          ? { kind, time }
          : /^\d{4}-\d{2}-\d{2}$/.test(startDate)
            ? { kind, startDate, time, everyDays }
            : null;
  // Recomputed on each render, so a preview that crosses "now" stays honest while the dialog is open.
  const now = new Date();
  const times = change ? changeTimes(posts, change, now) : new Map<string, Date>();
  const rows = [...posts].sort((a, b) => (times.get(a.id)?.getTime() ?? 0) - (times.get(b.id)?.getTime() ?? 0));
  const past = rows.filter((p) => (times.get(p.id)?.getTime() ?? 0) < now.getTime() + 60_000).length;
  const nothing = change?.kind === "shift" && change.days === 0 && change.hours === 0;
  // The channels' daily limit: the band's other posts, with these at their new times.
  const channelPosts = useChannelPosts(posts[0].bandId, posts.some((p) => hasLimit(p.platform)));
  const changed = posts.flatMap((p) => (times.get(p.id) ? [{ id: p.id, platform: p.platform, at: times.get(p.id)! }] : []));

  async function save() {
    setBusy(true);
    setError(null);
    const items = posts.map((p) => ({ id: p.id, scheduledAt: times.get(p.id)!.toISOString() }));
    const res = await fetch("/api/posts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "move", items }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't change the posts.");
    const r = (await res.json()) as { changed: number; skipped: number };
    onSaved(r.changed, r.skipped);
  }

  return (
    <Dialog open onClose={onClose} title={`Change dates of ${posts.length} post${posts.length === 1 ? "" : "s"}`}>
      <div role="radiogroup" aria-label="How" className="grid gap-2 sm:grid-cols-3">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            role="radio"
            aria-checked={kind === k.value}
            onClick={() => setKind(k.value)}
            className={cn(
              "rounded-lg border p-2.5 text-left text-sm transition-colors",
              kind === k.value ? "border-primary bg-secondary font-medium" : "hover:bg-secondary/60",
            )}
          >
            {k.label}
          </button>
        ))}
      </div>
      <p className="-mt-1 text-sm text-muted-foreground">{KINDS.find((k) => k.value === kind)!.hint}</p>

      <div className="flex flex-wrap items-end gap-3 text-sm">
        {kind === "shift" && (
          <>
            <label className="flex flex-col gap-1">
              Days
              <input
                type="number"
                min={0}
                max={365}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="h-9 w-20 rounded-md border bg-card px-2 tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              Hours
              <input
                type="number"
                min={0}
                max={23}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="h-9 w-20 rounded-md border bg-card px-2 tabular-nums"
              />
            </label>
            <div role="radiogroup" aria-label="Direction" className="flex rounded-md border p-0.5">
              {[
                { v: true, label: "Later" },
                { v: false, label: "Earlier" },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={later === o.v}
                  onClick={() => setLater(o.v)}
                  className={cn("h-8 rounded px-3", later === o.v ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </>
        )}
        {kind === "respace" && (
          <>
            <label className="flex flex-col gap-1">
              Starting
              <input
                type="date"
                value={startDate}
                min={localDate(new Date())}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 rounded-md border bg-card px-2 tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              How often
              <Select<number> value={everyDays} onChange={setEveryDays} options={EVERY_DAYS.map((d) => ({ value: d, label: everyLabel(d) }))} />
            </label>
          </>
        )}
        {kind !== "shift" && (
          <label className="flex flex-col gap-1">
            At
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-9 rounded-md border bg-card px-2 tabular-nums" />
          </label>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">Preview</p>
        <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border text-sm" aria-label="New times">
          {rows.map((p) => {
            const t = times.get(p.id);
            const isPast = t && t.getTime() < now.getTime() + 60_000;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2.5 py-1.5">
                <span className="inline-flex w-24 items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: PLATFORM_COLOR[p.platform] }} aria-hidden /> {PLATFORM_NAME[p.platform]}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {p.songTitle ?? "Video"}
                  {p.mode === "batch" && p.videoIndex ? ` · video ${p.videoIndex}` : ""}
                </span>
                <span className="tabular-nums text-muted-foreground line-through decoration-1">{shortWhen(p.scheduledAt)}</span>
                <span className={cn("tabular-nums font-medium", isPast && "text-red-700")}>{t ? shortWhen(t.toISOString()) : "—"}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {past > 0 && (
        <p className="text-sm text-red-800">
          {past === 1 ? "One post would" : `${past} posts would`} land in the past. Pick a later time{kind === "shift" ? " or move them less" : ""}.
        </p>
      )}
      {past === 0 && <LimitWarning others={channelPosts} changed={changed} />}
      {error && <p className="text-sm text-red-800">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || !change || nothing || past > 0} onClick={save}>
          Save {posts.length} new time{posts.length === 1 ? "" : "s"}
        </Button>
      </div>
    </Dialog>
  );
}
