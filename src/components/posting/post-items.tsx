"use client";

import { ExternalLink, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { PlatformId } from "@/lib/platforms";
import { PLATFORM_COLOR, PLATFORM_NAME } from "@/lib/posting";
import { cn } from "@/lib/utils";
import { refreshStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { hasLimit, LimitWarning, useChannelPosts } from "./limit-warning";

export type PostRow = {
  id: string;
  bandId?: string | null;
  platform: PlatformId;
  status: "scheduled" | "sending" | "sent" | "failed";
  scheduledAt: string;
  sentAt: string | null;
  text: string | null;
  title: string | null;
  error: string | null;
  /** When the worker tries again after a failed try (it backs off: 1, 5, 15, then every 30 min). */
  retryAfter: string | null;
  publicUrl: string | null;
  videoId: string | null;
  videoIndex: number | null;
  buildId: string | null;
  mode: "single" | "batch" | null;
  songId: string | null;
  songTitle: string | null;
};

export const shortWhen = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** "at 14:35", or "on Wed 3 Dec, 14:35" when it isn't today. */
const nextTryText = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? `at ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
    : `on ${shortWhen(iso)}`;
};
const STATUS: Record<PostRow["status"], string> = { scheduled: "Scheduled", sending: "Sending", sent: "Posted", failed: "Failed" };

/** Small chips for a video's posts: platform colour and when (or how it went). */
export function PostChips({ posts }: { posts: PostRow[] }) {
  if (!posts.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {posts.map((p) => (
        <span
          key={p.id}
          title={`${PLATFORM_NAME[p.platform]}: ${STATUS[p.status]} ${shortWhen(p.sentAt ?? p.scheduledAt)}${p.error ? `\n${p.error}` : ""}`}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium tabular-nums",
            p.status === "failed" && "border-red-300 bg-red-50 text-red-800",
            p.status === "sent" && "opacity-70",
          )}
        >
          <span className="size-2 rounded-full" style={{ background: PLATFORM_COLOR[p.platform] }} aria-hidden />
          {p.status === "scheduled" ? new Date(p.scheduledAt).toLocaleString(undefined, { day: "numeric", month: "short" }) : STATUS[p.status]}
        </span>
      ))}
    </div>
  );
}

/** One post with what can be done to it: move or remove it before it goes out, retry a failed one, open a posted one. */
export function PostItem({
  post,
  showVideo,
  onChanged,
  selected,
  onSelect,
  showText,
}: {
  post: PostRow;
  showVideo?: boolean;
  /** Show the start of the caption (and the YouTube title), to check them at a glance. */
  showText?: boolean;
  onChanged: () => void;
  /** With onSelect: a tick box to pick the post for changes to many at once (Posts page). */
  selected?: boolean;
  onSelect?: (on: boolean, shift: boolean) => void;
}) {
  const [moving, setMoving] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = post.status === "scheduled" || post.status === "failed";
  // The channel's other posts, for the daily-limit warning while picking a new time.
  const channelPosts = useChannelPosts(post.bandId, moving !== null && hasLimit(post.platform));
  const movedTo = moving ? new Date(moving) : null;

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/posts/${post.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't change the post.");
    setMoving(null);
    const at = typeof body.scheduledAt === "string" ? new Date(body.scheduledAt).getTime() : null;
    toast(
      at === null
        ? { title: "Post updated" }
        : at - Date.now() < 60_000
          ? { title: "Posting now", description: "It goes out within a minute.", variant: "info" }
          : {
              title: "Post moved",
              description: new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
            },
    );
    refreshStatus();
    onChanged();
  }
  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/posts/${post.id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't remove the post.");
    setConfirm(false);
    toast({ title: "Post removed", variant: "info" });
    refreshStatus();
    onChanged();
  }
  const toLocalInput = (iso: string) => {
    const d = new Date(iso);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-lg border p-2.5 text-sm",
        post.status === "sent" && "bg-secondary/40",
        selected && "border-primary bg-secondary/50",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {onSelect && (
          <input
            type="checkbox"
            aria-label={`Select ${PLATFORM_NAME[post.platform]} post, ${shortWhen(post.scheduledAt)}`}
            title={editable ? "Select (Shift-click to select a range)" : "Already going to Buffer"}
            disabled={!editable}
            checked={!!selected}
            onChange={() => {}}
            onClick={(e) => onSelect(!selected, e.shiftKey)}
            className="size-4 accent-primary disabled:opacity-40"
          />
        )}
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="size-2.5 rounded-full" style={{ background: PLATFORM_COLOR[post.platform] }} aria-hidden /> {PLATFORM_NAME[post.platform]}
        </span>
        <span className="tabular-nums">{shortWhen(post.sentAt ?? post.scheduledAt)}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
            post.status === "scheduled" && "bg-sky-100 text-sky-900",
            post.status === "sending" && "bg-amber-100 text-amber-900",
            post.status === "sent" && "bg-emerald-100 text-emerald-900",
            post.status === "failed" && "bg-red-100 text-red-900",
          )}
        >
          {post.status === "sending" && <Spinner className="size-3" aria-hidden />}
          {STATUS[post.status]}
        </span>
        {showVideo && post.videoId && (
          <Link href={`/videos/${post.videoId}`} className="min-w-0 truncate text-muted-foreground underline">
            {post.songTitle ?? "Video"}
            {post.mode === "batch" && post.videoIndex ? ` · video ${post.videoIndex}` : ""}
          </Link>
        )}
        <span className="ml-auto flex items-center gap-1">
          {post.status === "sent" && post.publicUrl && (
            <a
              href={post.publicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs underline hover:bg-secondary"
            >
              Open post <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
          {post.status === "failed" && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => patch({ scheduledAt: new Date().toISOString() })}>
              <RotateCcw aria-hidden /> Try again
            </Button>
          )}
          {editable && moving === null && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMoving(toLocalInput(post.scheduledAt))}>
              Move
            </Button>
          )}
          {editable &&
            (confirm ? null : (
              <Button size="icon" variant="ghost" className="size-8" aria-label="Remove post" title="Remove post" onClick={() => setConfirm(true)}>
                <Trash2 aria-hidden />
              </Button>
            ))}
        </span>
      </div>
      {showText && (post.title || post.text) && (
        <p className="truncate text-xs text-muted-foreground" title={[post.title, post.text].filter(Boolean).join("\n\n")}>
          {post.title && <span className="font-medium text-foreground">{post.title} · </span>}
          {post.text?.replace(/\s+/g, " ")}
        </p>
      )}
      {moving !== null && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (moving) patch({ scheduledAt: new Date(moving).toISOString() });
          }}
        >
          <input
            type="datetime-local"
            aria-label="New time"
            value={moving}
            min={toLocalInput(new Date().toISOString())}
            onChange={(e) => setMoving(e.target.value)}
            className="h-9 rounded-md border bg-card px-2 tabular-nums"
          />
          <Button size="sm" type="submit" disabled={busy || !moving}>
            Save time
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setMoving(null)}>
            Cancel
          </Button>
        </form>
      )}
      {movedTo && !Number.isNaN(movedTo.getTime()) && hasLimit(post.platform) && (
        <LimitWarning others={channelPosts} changed={[{ id: post.id, platform: post.platform, at: movedTo }]} />
      )}
      {post.error && post.status !== "sent" && (
        <p className={cn("text-xs", post.status === "failed" ? "text-red-800" : "text-amber-800")}>
          {post.error}
          {post.status === "scheduled" && post.retryAfter && ` Next try ${nextTryText(post.retryAfter)}.`}
        </p>
      )}
      {confirm && (
        <ConfirmDialog
          title={`Remove this ${PLATFORM_NAME[post.platform]} post?`}
          onClose={() => setConfirm(false)}
          facts={["The video stays; it just won't be posted here.", "If only the time is wrong, move it instead."]}
          keepLabel="Keep it"
          safer={{
            label: "Move instead",
            onClick: () => {
              setConfirm(false);
              setMoving(toLocalInput(post.scheduledAt));
            },
          }}
          action={{ label: "Remove post", icon: Trash2, onClick: remove }}
          busy={busy}
          error={error}
        />
      )}
      {error && <p className="text-xs text-red-800">{error}</p>}
    </div>
  );
}
