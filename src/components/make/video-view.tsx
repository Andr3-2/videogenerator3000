"use client";

import { AlertTriangle, ArrowLeft, Download, Plus, RotateCcw, Send, Square, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OverlayControls, PlatformOverlay } from "@/components/captions/platform-overlay";
import { Button, buttonVariants } from "@/components/ui/button";
import type { PlatformId } from "@/lib/platforms";
import { MediaControls } from "@/components/media-controls";
import { PlayerSurface } from "@/components/player-surface";
import { PostDialog } from "@/components/posting/post-dialog";
import { PostItem, type PostRow } from "@/components/posting/post-items";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { cn, formatMs } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppStatus } from "@/components/shell/status";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { refreshStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { keepIfSame } from "@/lib/same-json";

type Video = {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "paused";
  progress: number;
  error: string | null;
  hasFile: boolean;
  overlayWarnings: string[];
  createdAt: string;
  startMs: number;
  endMs: number;
  partName: string | null;
  song: { id: string; title: string } | null; // null when the song was deleted and the video kept
  songTitle: string | null;
  style: { id: string; name: string } | null;
  buildId: string;
  mode: "single" | "batch" | "lyric";
  index: number;
  batchSize: number | null;
  isFavourite: boolean;
  prevId: string | null;
  nextId: string | null;
  position: number;
  count: number;
};

export function VideoView({ id }: { id: string }) {
  const router = useRouter();
  const [video, setVideo] = useState<Video | null>(null);
  const [missing, setMissing] = useState(false);
  const [platform, setPlatform] = useState<PlatformId | null>("tiktok");
  const [zones, setZones] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(videoRef);

  const [posts, setPosts] = useState<PostRow[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deletingNow, setDeletingNow] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stoppingNow, setStoppingNow] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  // A band that only makes videos has no Post button; Download MP4 becomes the main action.
  const canPost = useAppStatus()?.setup.posting ?? true;
  const load = useCallback(async () => {
    const [res, p] = await Promise.all([fetch(`/api/videos/${id}`), fetch(`/api/posts?videoId=${id}`)]);
    if (!res.ok) return setMissing(true);
    const fresh = await res.json();
    setVideo((prev) => keepIfSame(prev, fresh));
    if (p.ok) {
      const freshPosts = await p.json();
      setPosts((prev) => keepIfSame(prev, freshPosts));
    }
  }, [id]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // Poll while the render is waiting or running.
  const busy = video?.status === "queued" || video?.status === "running";
  const postsMoving = posts.some((p) => p.status === "sending" || p.status === "scheduled");
  useEffect(() => {
    if (!busy && !postsMoving) return;
    const t = setInterval(load, busy ? 2000 : 15_000);
    return () => clearInterval(t);
  }, [busy, postsMoving, load]);

  if (missing) return <p className="text-sm text-muted-foreground">This video doesn&apos;t exist any more.</p>;
  if (!video)
    return (
      <div className="flex flex-col items-center gap-4" role="status" aria-label="Loading">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="aspect-[9/16] w-full max-w-[360px] rounded-xl" />
      </div>
    );

  async function retry() {
    await fetch(`/api/videos/${id}/rerender`, { method: "POST" });
    load();
  }

  async function stop() {
    setStopError(null);
    setStoppingNow(true);
    const res = await fetch(`/api/videos/${id}/stop`, { method: "POST" });
    setStoppingNow(false);
    if (!res.ok) return setStopError((await res.json().catch(() => null))?.error ?? "Could not stop the render.");
    setStopping(false);
    toast({ title: "Render stopped" });
    refreshStatus();
    load();
  }

  async function remove() {
    setDeleteError(null);
    setDeletingNow(true);
    const res = await fetch(`/api/videos/${id}`, { method: "DELETE" });
    setDeletingNow(false);
    if (!res.ok) return setDeleteError((await res.json().catch(() => null))?.error ?? "Could not delete the video.");
    setDeleting(false);
    toast({ title: "Video deleted" });
    refreshStatus();
    router.push(video?.mode === "batch" ? `/batches/${video.buildId}` : "/videos");
  }
  const unsent = posts.filter((p) => p.status === "scheduled" || p.status === "failed").length;
  const sent = posts.filter((p) => p.status === "sent").length;

  const pct = Math.round(video.progress * 100);

  return (
    <div className="flex flex-col gap-5">
      {video.mode === "batch" ? (
        <Link href={`/batches/${video.buildId}`} className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> {video.songTitle ? `${video.songTitle}: ` : ""}batch of {video.batchSize ?? "videos"}
        </Link>
      ) : (
        video.song && (
          <Link href={`/songs/${video.song.id}`} className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> {video.song.title}
          </Link>
        )
      )}
      {!video.song && (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm">
          From &ldquo;{video.songTitle ?? "a deleted song"}&rdquo;, which was deleted. The MP4 is kept, but it can&apos;t be rendered again.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{video.mode === "batch" ? `Video ${video.index}` : video.mode === "lyric" ? "Lyric video" : "Video"}</h1>
        <span className="text-sm text-muted-foreground">
          {video.partName ? `${video.partName}: ` : ""}
          {formatMs(video.startMs)} – {formatMs(video.endMs)} · {formatMs(video.endMs - video.startMs)} · {video.style?.name ?? "deleted style"}
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-[300px] flex-[1_1_380px] flex-col gap-3">
          {video.status === "done" && video.hasFile ? (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <OverlayControls platform={platform} onPlatform={setPlatform} zones={zones} onZones={setZones} />
              </div>
              <PlayerSurface
                target={videoRef}
                className="mx-auto w-full max-w-[360px] animate-pop-in cursor-pointer overflow-hidden rounded-xl border bg-black shadow-sm"
                onPrev={video.prevId ? () => router.push(`/videos/${video.prevId}`) : undefined}
                onNext={video.nextId ? () => router.push(`/videos/${video.nextId}`) : undefined}
                prevLabel="Previous video"
                nextLabel="Next video"
              >
                {/* The overlay is drawn over the player only; it is not in the MP4. */}
                <video ref={videoRef} src={`/api/videos/${id}/file`} className="block aspect-[9/16] w-full" autoPlay loop playsInline />
                <PlatformOverlay platform={platform} zones={zones} />
              </PlayerSurface>
              <MediaControls target={videoRef} className="mx-auto max-w-[360px]" />
              <p className="text-center text-xs text-muted-foreground">
                {video.count > 1 && `Video ${video.position} of ${video.count} · ← → to move between them · `}
                Click or Space to pause, scroll on the video for volume.
              </p>
            </>
          ) : video.status === "failed" ? (
            <div className="flex aspect-[9/16] w-full max-w-[360px] flex-col items-center justify-center gap-3 self-center rounded-xl border bg-card p-6 text-center">
              <AlertTriangle className="size-8 text-red-600" aria-hidden />
              <p className="font-medium">{video.error?.startsWith("Stopped") ? "Render stopped" : "The render failed"}</p>
              <p className="text-sm text-muted-foreground">{video.error ?? "Unknown error."}</p>
              {video.song && (
                <Button onClick={retry}>
                  <RotateCcw aria-hidden /> Try again
                </Button>
              )}
            </div>
          ) : (
            <div className="flex aspect-[9/16] w-full max-w-[360px] flex-col items-center justify-center gap-4 self-center rounded-xl border bg-card p-6 text-center">
              <p className="font-medium">{video.status === "paused" ? "Rendering paused" : video.status === "queued" ? "Waiting to render…" : `Rendering… ${pct}%`}</p>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-secondary"
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full bg-primary transition-[width]" style={{ width: `${video.status === "queued" || video.status === "paused" ? 0 : pct}%` }} />
              </div>
              <p className="text-xs text-muted-foreground">
                {video.status === "paused"
                  ? "Its batch is paused. Resume it on the batch page."
                  : "Renders run on your PC's CPU. You can leave this page; it keeps going."}
              </p>
              <Button variant="outline" size="sm" onClick={() => setStopping(true)}>
                <Square aria-hidden /> Stop
              </Button>
            </div>
          )}
        </div>

        <div className="flex min-w-[260px] flex-[1_1_280px] flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {canPost && (
              <Button onClick={() => setPosting(true)} disabled={!video.hasFile}>
                <Send aria-hidden /> Post…
              </Button>
            )}
            {video.hasFile ? (
              <a href={`/api/videos/${id}/file?download=1`} className={buttonVariants({ variant: canPost ? "outline" : "default" })}>
                <Download aria-hidden /> Download MP4
              </a>
            ) : (
              <Button variant={canPost ? "outline" : "default"} disabled>
                <Download aria-hidden /> Download MP4
              </Button>
            )}
            {video.mode === "batch" && video.hasFile && (
              <Button
                variant="outline"
                aria-pressed={video.isFavourite}
                onClick={async () => {
                  await fetch(`/api/videos/${id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ isFavourite: !video.isFavourite }),
                  });
                  load();
                }}
              >
                <Star className={cn(video.isFavourite && "fill-amber-400 text-amber-500")} aria-hidden /> {video.isFavourite ? "Starred" : "Star"}
              </Button>
            )}
            {video.song && (
              <Link href={video.mode === "lyric" ? "/lyric-video" : `/make?song=${video.song.id}`} className={buttonVariants({ variant: "outline" })}>
                <Plus aria-hidden /> Make another
              </Link>
            )}
            <Button variant="ghost" onClick={() => setDeleting(true)} disabled={busy}>
              <Trash2 aria-hidden /> Delete
            </Button>
          </div>
          {video.overlayWarnings.length > 0 ? (
            <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle className="size-4" aria-hidden /> Captions behind app buttons
              </p>
              <ul className="mt-1 list-disc pl-5">
                {video.overlayWarnings.slice(0, 6).map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">No caption sits behind TikTok, Instagram or YouTube buttons.</p>
          )}
          {/* Posts made before posting was turned off still show. */}
          {(canPost || posts.length > 0) && (
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Posts</h2>
            {posts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Not posted yet. Post… sends it to Instagram, YouTube and TikTok through Buffer, now or on a schedule.
              </p>
            ) : (
              posts.map((p) => <PostItem key={p.id} post={p} onChanged={load} />)
            )}
          </div>
          )}
          {posting && (
            <PostDialog
              videos={[{ id, index: video.index }]}
              songTitle={video.songTitle ?? video.song?.title ?? null}
              onClose={() => setPosting(false)}
              onPosted={() => {
                setPosting(false);
                load();
              }}
            />
          )}
        </div>
      </div>
      {stopping && (
        <ConfirmDialog
          title="Stop this render?"
          onClose={() => setStopping(false)}
          facts={[
            video.status === "running" && `It's ${pct}% done; that's lost, and Try again starts it over.`,
            "The video stays here as stopped: try again or delete it.",
          ]}
          keepLabel="Keep rendering"
          action={{ label: "Stop render", icon: Square, onClick: stop }}
          busy={stoppingNow}
          error={stopError}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this video?"
          onClose={() => setDeleting(false)}
          facts={[
            "The video and its MP4 are deleted. This can't be undone.",
            unsent > 0 && `Its ${unsent} post${unsent === 1 ? "" : "s"} not sent yet ${unsent === 1 ? "is" : "are"} cancelled.`,
            sent > 0 && `What's already posted stays on the platforms (${sent}).`,
            video.isFavourite && "You starred this one.",
          ]}
          keepLabel="Keep it"
          action={{ label: "Delete video", icon: Trash2, onClick: remove }}
          busy={deletingNow}
          error={deleteError}
        />
      )}
    </div>
  );
}
