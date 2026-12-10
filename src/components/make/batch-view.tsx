"use client";

import { AlertTriangle, ArrowLeft, CircleStop, Download, Layers, MoreHorizontal, Pause, Play, Plus, RotateCcw, Send, Star, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OverlayControls, PlatformOverlay } from "@/components/captions/platform-overlay";
import { CheckField } from "@/components/captions/controls";
import { PostDialog } from "@/components/posting/post-dialog";
import { PostChips, type PostRow } from "@/components/posting/post-items";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import type { PlatformId } from "@/lib/platforms";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { cn, formatMs } from "@/lib/utils";
import { PageSkeleton } from "@/components/ui/skeleton";
import { refreshStatus, useAppStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";

type Video = {
  id: string;
  index: number;
  status: "queued" | "running" | "done" | "failed" | "paused";
  progress: number;
  error: string | null;
  hasFile: boolean;
  isFavourite: boolean;
  overlayWarnings: string[];
  shots: number;
  style: { id: string; name: string | null };
  part: { name: string | null; startMs: number; endMs: number };
};
type Batch = {
  id: string;
  mode: "single" | "batch";
  batchSize: number | null;
  startMs: number;
  endMs: number;
  pacing: "steady" | "smart" | "energy";
  song: { id: string; title: string } | null;
  songTitle: string | null;
  styles: { id: string; name: string | null }[];
  moods: { id: string; name: string }[];
  parts: { name: string | null; startMs: number; endMs: number }[];
  videos: Video[];
};

const PACE = { steady: "Slow cuts", smart: "Medium cuts", energy: "Fast cuts" } as const;
const short = (ms: number) => formatMs(ms).split(".")[0];
const busy = (v: Video) => v.status === "queued" || v.status === "running";
const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** The results wall: every video of a batch side by side, to star the keepers and clear the rest. */
export function BatchView({ id }: { id: string }) {
  const router = useRouter();
  const [batch, setBatch] = useState<Batch | null | undefined>(undefined);
  const [platform, setPlatform] = useState<PlatformId | null>("tiktok");
  const [zones, setZones] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [confirm, setConfirm] = useState<null | "rest" | "all" | Video>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false); // the cancel dialog is open
  const [pausing, setPausing] = useState(false);
  const [posting, setPosting] = useState(false);
  // A band that only makes videos has no Post button; Download all becomes the main action.
  const canPost = useAppStatus()?.setup.posting ?? true;
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [deleteFinished, setDeleteFinished] = useState(false);
  const [stopping, setStopping] = useState(false);

  const load = useCallback(async () => {
    const [res, p] = await Promise.all([fetch(`/api/builds/${id}`), fetch(`/api/posts?build=${id}`)]);
    setBatch(res.ok ? await res.json() : null);
    if (p.ok) setPosts(await p.json());
  }, [id]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const working = batch?.videos.some(busy) ?? false;
  // Scheduled and sending posts change status on their own (the worker sends them): follow them too, more slowly.
  const postsMoving = posts.some((p) => p.status === "sending" || p.status === "scheduled");
  useEffect(() => {
    if (!working && !postsMoving) return;
    const t = setInterval(load, working ? 2000 : 15_000);
    return () => clearInterval(t);
  }, [working, postsMoving, load]);

  if (batch === undefined) return <PageSkeleton tall />;
  if (batch === null)
    return (
      <div className="flex flex-col items-start gap-3">
        <p>This batch doesn&apos;t exist any more.</p>
        <Link href="/" className="underline">
          Back to Songs
        </Link>
      </div>
    );

  const total = batch.videos.length;
  const done = batch.videos.filter((v) => v.status === "done").length;
  const failed = batch.videos.filter((v) => v.status === "failed").length;
  const starred = batch.videos.filter((v) => v.isFavourite);
  const running = batch.videos.find((v) => v.status === "running");
  const queue = batch.videos.filter((v) => v.status === "queued");
  const paused = batch.videos.filter((v) => v.status === "paused");

  async function pauseBatch(action: "pause" | "resume") {
    setPausing(true);
    const res = await fetch(`/api/builds/${id}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setPausing(false);
    if (!res.ok) toast({ title: (await res.json().catch(() => null))?.error ?? "That didn't work.", variant: "error" });
    else toast(action === "pause" ? "Rendering paused" : "Rendering resumed");
    refreshStatus();
    load();
  }
  const overall = ((done + failed + (running?.progress ?? 0)) / Math.max(total, 1)) * 100;
  const shown = starredOnly ? starred : batch.videos;

  async function toggleStar(v: Video) {
    setBatch((b) => b && { ...b, videos: b.videos.map((x) => (x.id === v.id ? { ...x, isFavourite: !x.isFavourite } : x)) });
    await fetch(`/api/videos/${v.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFavourite: !v.isFavourite }),
    });
  }

  async function retry(v: Video) {
    await fetch(`/api/videos/${v.id}/rerender`, { method: "POST" });
    toast({ title: `Rendering video ${v.index} again`, variant: "info" });
    refreshStatus();
    load();
  }

  async function cancelBatch() {
    setStopping(true);
    setError(null);
    const res = await fetch(`/api/builds/${id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteFinished }),
    });
    setStopping(false);
    const data = await res.json().catch(() => null);
    if (!res.ok) return setError(data?.error ?? "Could not cancel the batch.");
    setCancelling(false);
    toast({
      title: "Batch cancelled",
      description: data?.left ? `${data.left} finished video${data.left === 1 ? "" : "s"} kept.` : undefined,
      variant: "info",
    });
    refreshStatus();
    if (data?.left === 0) return router.push(batch?.song ? `/songs/${batch.song.id}` : "/");
    load();
  }

  async function doDelete() {
    if (!confirm) return;
    setError(null);
    const url = typeof confirm === "string" ? `/api/builds/${id}?videos=${confirm}` : `/api/videos/${confirm.id}`;
    const res = await fetch(url, { method: "DELETE" });
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not delete.");
    const data = typeof confirm === "string" ? await res.json().catch(() => null) : null;
    toast({ title: typeof confirm === "string" ? "Videos deleted" : `Video ${confirm.index} deleted`, variant: "info" });
    setConfirm(null);
    if (data && data.left === 0) return router.push(batch?.song ? `/songs/${batch.song.id}` : "/");
    load();
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {batch.song ? (
        <Link href={`/songs/${batch.song.id}`} className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> {batch.song.title}
        </Link>
      ) : (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm">
          From &ldquo;{batch.songTitle ?? "a deleted song"}&rdquo;, which was deleted. The MP4s are kept, but they can&apos;t be rendered again.
        </p>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Layers className="size-6" aria-hidden /> Batch of {total}
          </h1>
          <p className="text-sm text-muted-foreground">
            {batch.parts.length > 1
              ? `${batch.parts.length} parts: ${batch.parts.map((p) => p.name ?? `${short(p.startMs)}–${short(p.endMs)}`).join(", ")}`
              : `${batch.parts[0]?.name ? `${batch.parts[0].name}, ` : ""}${short(batch.startMs)}–${short(batch.endMs)} (${Math.round((batch.endMs - batch.startMs) / 1000)} s)`}{" "}
            · {PACE[batch.pacing]}
            {batch.moods.length > 0 && ` · ${batch.moods.map((m) => m.name).join(", ")}`}
            {` · ${batch.styles.map((s) => s.name ?? "deleted style").join(", ")}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <BatchMenu
            canDeleteRest={starred.length > 0 && starred.length < total}
            onDeleteRest={() => setConfirm("rest")}
            onDeleteAll={() => setConfirm("all")}
          />
          {batch.song && (
            <Link href={`/make?song=${batch.song.id}`} className={buttonVariants({ variant: "outline" })}>
              <Plus aria-hidden /> Make another
            </Link>
          )}
          {starred.some((v) => v.hasFile) ? (
            <a href={`/api/builds/${id}/download?favourites=1`} className={buttonVariants({ variant: canPost ? "outline" : "default" })}>
              <Download aria-hidden /> Download starred
            </a>
          ) : (
            <a
              href={`/api/builds/${id}/download`}
              className={cn(buttonVariants({ variant: canPost ? "outline" : "default" }), !done && "pointer-events-none opacity-50")}
              aria-disabled={!done}
            >
              <Download aria-hidden /> Download all
            </a>
          )}
          {canPost && (
            <Button
              onClick={() => setPosting(true)}
              disabled={!starred.some((v) => v.hasFile)}
              title={starred.length ? undefined : "Star the videos to post first"}
            >
              <Send aria-hidden /> Post starred{starred.some((v) => v.hasFile) ? ` (${starred.filter((v) => v.hasFile).length})` : ""}
            </Button>
          )}
        </div>
      </div>

      {(working || paused.length > 0) && (
        <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-start gap-4">
            <Progress value={overall} className="min-w-64 flex-1">
              <ProgressLabel className="flex items-center gap-2 font-normal">
                {working ? <Spinner className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
                {running
                  ? `Rendering video ${running.index} of ${total}`
                  : working
                    ? `Waiting for the renderer (${queue.length} in line)`
                    : `Rendering paused (${paused.length} waiting)`}
              </ProgressLabel>
              <ProgressValue />
            </Progress>
            {working ? (
              <Button variant="outline" disabled={pausing} onClick={() => pauseBatch("pause")}>
                <Pause aria-hidden /> Pause
              </Button>
            ) : (
              <Button disabled={pausing} onClick={() => pauseBatch("resume")}>
                <Play aria-hidden /> Resume
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                setDeleteFinished(false);
                setError(null);
                setCancelling(true);
              }}
            >
              <CircleStop aria-hidden /> Cancel batch
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {working
              ? `${done} of ${total} ready. Videos render one after another on your PC's CPU; you can leave this page and star the ready ones meanwhile. Pause gives the CPU back.`
              : `${done} of ${total} ready. The rest wait until you resume; a video that was rendering starts over.`}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <OverlayControls platform={platform} onPlatform={setPlatform} zones={zones} onZones={setZones} />
        <CheckField label={`Starred only (${starred.length})`} checked={starredOnly} onChange={setStarredOnly} />
        <span className="ml-auto text-muted-foreground">Hover a video to play it. Star the ones worth {canPost ? "posting" : "keeping"}.</span>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nothing starred yet.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
          {shown.map((v) => (
            <li key={v.id}>
              <WallCard
                video={v}
                platform={platform}
                zones={zones}
                place={queue.indexOf(v) + 1}
                onStar={() => toggleStar(v)}
                onRetry={() => retry(v)}
                onDelete={() => setConfirm(v)}
                canRetry={Boolean(batch.song)}
                posts={posts.filter((p) => p.videoId === v.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {posting && (
        <PostDialog
          videos={starred.filter((v) => v.hasFile).map((v) => ({ id: v.id, index: v.index }))}
          songTitle={batch.songTitle}
          onClose={() => setPosting(false)}
          onPosted={() => {
            setPosting(false);
            load();
          }}
        />
      )}

      {cancelling && (
        <Dialog open onClose={() => setCancelling(false)} title="Cancel this batch?">
          <p className="text-sm">
            Stops rendering now. The {total - done - failed} video{total - done - failed === 1 ? "" : "s"} not finished yet{" "}
            {total - done - failed === 1 ? "is" : "are"} removed
            {running ? ", including the one rendering" : ""}.{done + failed === 1 && " The one already finished stays on this wall."}
            {done + failed > 1 && ` The ${done + failed} already finished stay on this wall.`}
          </p>
          {done + failed > 0 && (
            <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
              <input type="checkbox" checked={deleteFinished} onChange={(e) => setDeleteFinished(e.target.checked)} className="mt-0.5 accent-primary" />
              <span>
                Also delete the {done + failed} finished video{done + failed === 1 ? "" : "s"}
                {starred.length > 0 && ` (${starred.length} starred)`}. This can&apos;t be undone.
              </span>
            </label>
          )}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setCancelling(false)}>
              Keep rendering
            </Button>
            <Button variant="destructive" onClick={cancelBatch} disabled={stopping}>
              <CircleStop aria-hidden /> {stopping ? "Cancelling…" : deleteFinished || done + failed === 0 ? "Cancel and delete the batch" : "Cancel batch"}
            </Button>
          </div>
        </Dialog>
      )}

      {confirm && (
        <Dialog
          open
          onClose={() => setConfirm(null)}
          title={confirm === "rest" ? "Delete the videos you didn't star?" : confirm === "all" ? "Delete this whole batch?" : `Delete video ${confirm.index}?`}
        >
          <p className="text-sm">
            {confirm === "rest"
              ? `Deletes ${total - starred.length} video${total - starred.length === 1 ? "" : "s"} and their MP4s, and keeps the ${starred.length} you starred.`
              : confirm === "all"
                ? `Deletes all ${total} videos and their MP4s.`
                : "Deletes this video and its MP4."}{" "}
            Videos still rendering are skipped. This can&apos;t be undone.
          </p>
          {confirm === "all" && starred.length > 0 && (
            <p className="rounded-md bg-secondary px-3 py-2 text-sm">
              You starred {starred.length}. To keep them,{" "}
              <button type="button" className="font-medium underline" onClick={() => setConfirm("rest")}>
                delete only the rest
              </button>
              .
            </p>
          )}
          {typeof confirm !== "string" && confirm.isFavourite && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">You starred this one.</p>
          )}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={doDelete}>
              <Trash2 aria-hidden />{" "}
              {confirm === "rest" ? `Delete ${total - starred.length} videos` : confirm === "all" ? `Delete all ${total}` : "Delete video"}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function WallCard({
  video,
  platform,
  zones,
  place,
  onStar,
  onRetry,
  onDelete,
  canRetry,
  posts,
}: {
  video: Video;
  platform: PlatformId | null;
  zones: boolean;
  place: number;
  onStar: () => void;
  onRetry: () => void;
  onDelete: () => void;
  canRetry: boolean;
  posts: PostRow[];
}) {
  const ref = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(ref);
  const ready = video.status === "done" && video.hasFile;
  const play = () => ref.current?.play().catch(() => undefined);
  const stop = () => {
    const v = ref.current;
    if (!v) return;
    v.pause();
    v.currentTime = 0.5;
  };

  return (
    <div className={cn("flex flex-col gap-1.5 rounded-xl p-1", video.isFavourite && "bg-amber-100/70 ring-2 ring-amber-400")}>
      <div className="relative aspect-[9/16] overflow-hidden rounded-lg border bg-zinc-900" onMouseEnter={play} onMouseLeave={stop}>
        {ready ? (
          // Mounts when the render finishes, so each video pops in as it becomes ready.
          <Link href={`/videos/${video.id}`} aria-label={`Open video ${video.index}`} className="absolute inset-0 animate-pop-in">
            {/* #t=0.5 shows a frame from the video as its picture before it plays. */}
            <video ref={ref} src={`/api/videos/${video.id}/file#t=0.5`} muted loop playsInline preload="metadata" className="size-full object-cover" />
            <PlatformOverlay platform={platform} zones={zones} />
          </Link>
        ) : video.status === "failed" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-xs text-white">
            <AlertTriangle className="size-5 text-amber-400" aria-hidden />
            <span className="line-clamp-4">{video.error ?? "The render failed."}</span>
            {canRetry && (
              <Button size="sm" variant="secondary" onClick={onRetry}>
                <RotateCcw aria-hidden /> Try again
              </Button>
            )}
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col justify-end gap-2 p-3 text-white">
            {video.status === "paused" ? (
              <Badge variant="warning" className="gap-1.5 self-start">
                <Pause className="size-3" aria-hidden /> Paused
              </Badge>
            ) : (
              <Badge variant="info" className="gap-1.5 self-start">
                <Spinner className="size-3" aria-hidden /> {video.status === "running" ? "Rendering" : place === 1 ? "Next" : `${ordinal(place)} in line`}
              </Badge>
            )}
            {video.status === "running" && (
              <Progress value={video.progress * 100} className="[&_[role=progressbar]]:bg-white/20">
                <ProgressLabel className="text-xs font-normal text-white/80">Video {video.index}</ProgressLabel>
                <ProgressValue className="text-xs text-white/80" />
              </Progress>
            )}
          </div>
        )}
        <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">
          {video.index}
        </span>
        {ready && (
          <button
            type="button"
            onClick={onStar}
            aria-pressed={video.isFavourite}
            aria-label={video.isFavourite ? `Unstar video ${video.index}` : `Star video ${video.index}`}
            className={cn(
              "absolute right-1.5 top-1.5 z-10 grid size-9 place-items-center rounded-full",
              video.isFavourite ? "bg-amber-400 text-black" : "bg-black/60 text-white hover:bg-black/80",
            )}
          >
            <Star className={cn("size-5", video.isFavourite && "fill-current")} aria-hidden />
          </button>
        )}
      </div>
      <div className="flex items-center gap-1 px-0.5 text-xs">
        <span
          className="min-w-0 flex-1 truncate"
          title={`${video.style.name ?? "deleted style"} · ${video.part.name ?? ""} ${short(video.part.startMs)}–${short(video.part.endMs)}`}
        >
          {video.style.name ?? "deleted style"}
          <span className="text-muted-foreground"> · {video.part.name ?? `${short(video.part.startMs)}–${short(video.part.endMs)}`}</span>
        </span>
        {video.overlayWarnings.length > 0 && (
          <span title={video.overlayWarnings.join("\n")} className="text-amber-600">
            <AlertTriangle className="size-4" aria-label={`${video.overlayWarnings.length} caption warnings`} />
          </span>
        )}
        {video.status !== "running" && (
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete video ${video.index}`}
            className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
      <PostChips posts={posts} />
    </div>
  );
}

/** ⋯ menu: the rare, destructive actions. */
function BatchMenu({ canDeleteRest, onDeleteRest, onDeleteAll }: { canDeleteRest: boolean; onDeleteRest: () => void; onDeleteAll: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const item = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm disabled:opacity-50";
  return (
    <div ref={box} className="relative">
      <Button variant="outline" size="icon" aria-label="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MoreHorizontal aria-hidden />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-56 overflow-hidden rounded-md border bg-card py-1 shadow-md">
          <button
            role="menuitem"
            type="button"
            disabled={!canDeleteRest}
            title={canDeleteRest ? undefined : "Star the videos to keep first"}
            onClick={() => (setOpen(false), onDeleteRest())}
            className={cn(item, "hover:bg-secondary")}
          >
            <Star className="size-4" aria-hidden /> Delete the ones not starred…
          </button>
          <button role="menuitem" type="button" onClick={() => (setOpen(false), onDeleteAll())} className={cn(item, "text-red-700 hover:bg-red-50")}>
            <Trash2 className="size-4" aria-hidden /> Delete batch…
          </button>
        </div>
      )}
    </div>
  );
}
