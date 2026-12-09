"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { PlatformId } from "@/lib/platforms";
import { sharedText } from "@/lib/post-groups";
import { CAPTION_LIMITS, PLATFORM_COLOR, PLATFORM_NAME } from "@/lib/posting";
import { cn } from "@/lib/utils";
import type { PostRow } from "./post-items";

/** One caption (and, for YouTube, one title) for many posts on one platform. */
export function BulkCaptionDialog({
  platform,
  posts,
  label,
  onClose,
  onSaved,
}: {
  platform: PlatformId;
  posts: PostRow[];
  /** What these posts are, e.g. the song and batch. */
  label: string;
  onClose: () => void;
  onSaved: (changed: number, skipped: number) => void;
}) {
  const shared = sharedText(posts);
  const titles = new Set(posts.map((p) => p.title ?? ""));
  const sharedTitle = titles.size === 1 ? [...titles][0] : null;
  const [text, setText] = useState(shared ?? posts[0]?.text ?? "");
  const [title, setTitle] = useState(sharedTitle ?? posts[0]?.title ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limit = CAPTION_LIMITS[platform];
  const youtube = platform === "youtube";
  const noun = youtube ? "description" : "caption";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/posts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "text", ids: posts.map((p) => p.id), text, ...(youtube && title.trim() ? { title: title.trim() } : {}) }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? `Couldn't change the ${noun}s.`);
    const r = (await res.json()) as { changed: number; skipped: number };
    onSaved(r.changed, r.skipped);
  }

  return (
    <Dialog open onClose={onClose} title={`Edit the ${noun} of ${posts.length} ${PLATFORM_NAME[platform]} post${posts.length === 1 ? "" : "s"}`}>
      <form onSubmit={save} className="flex flex-col gap-3">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <span className="size-2.5 rounded-full" style={{ background: PLATFORM_COLOR[platform] }} aria-hidden />
          {label}
        </p>
        {shared === null && (
          <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900">
            These posts have different {noun}s. Saving gives them all the one below (it starts as the first post&apos;s).
          </p>
        )}
        {youtube && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Title
            <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="The title shown on the Short" />
            {sharedTitle === null && <span className="text-xs font-normal text-muted-foreground">They have different titles; saving gives them all this one.</span>}
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">
          <span className="flex justify-between">
            {youtube ? "Description" : "Caption"}
            <span className={cn("font-normal tabular-nums", text.length > limit ? "text-red-700" : "text-muted-foreground")}>
              {text.length}/{limit}
            </span>
          </span>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-48" autoFocus />
        </label>
        {error && <p className="text-sm text-red-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || text.length > limit || (youtube && !title.trim())}>
            Save for {posts.length} post{posts.length === 1 ? "" : "s"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
