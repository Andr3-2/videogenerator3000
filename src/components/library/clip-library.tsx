"use client";

import { AlertTriangle, Captions, ChevronLeft, Clapperboard, FolderOpen, Tag, ChevronRight, ExternalLink, FolderInput, Layers, Pause, RotateCcw, Scissors, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { formatMs } from "@/lib/utils";
import { FilterBar, FilterChip, FilterGroup, NoMatches } from "@/components/ui/filters";
import { SearchField } from "@/components/ui/search-field";
import { useUrlFilters } from "@/lib/use-url-filters";
import { MediaControls } from "@/components/media-controls";
import { PlayerSurface } from "@/components/player-surface";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { CutClip } from "./cut-clip";
import { DownloadControls } from "./download-controls";
import { FramingEditor, type Framing } from "./framing-editor";
import { TrimEditor, type Trim } from "./trim-editor";
import { ClipPreview } from "./clip-preview";
import { Segmented } from "@/components/captions/controls";
import { trimOf } from "@/lib/clip-framing";
import { useHover } from "@/lib/use-hover";
import { AssetCard, CARD_GRID } from "@/components/ui/asset-card";
import type { MenuItem } from "@/components/ui/menu";
import { SelectionBar, useSelection } from "@/components/ui/selection";
import { uploadProblem } from "@/lib/video-upload";
import { MoodPicker, useMoodChoice, type Mood } from "./mood-picker";

export type Clip = {
  id: string;
  name: string | null;
  source: "upload" | "watched" | "pexels" | "pixabay" | "youtube";
  sourceUrl: string | null;
  author: string | null;
  authorUrl: string | null;
  originalWidth: number | null;
  originalHeight: number | null;
  fit: "crop" | "blur";
  cropX: number;
  cropY: number;
  zoom: number;
  /** Changes whenever the clip's file is made again: added to its picture and video links so they reload. */
  version: string;
  durationMs: number | null;
  originalDurationMs: number | null;
  cutStartMs: number | null;
  cutEndMs: number | null;
  /** A source: a clip cut into pieces. It opens as a page holding its clips and isn't used in videos itself. */
  isSource: boolean;
  licence: string | null;
  parentId: string | null;
  clipCount: number;
  readyCount: number;
  busyCount: number;
  /** Pieces of a source waiting because its cutting was paused. */
  pausedCount: number;
  /** The original is here (downloaded or imported): pausing or stopping now affects the conversion. */
  hasOriginal: boolean;
  status: "queued" | "running" | "done" | "failed" | "paused";
  progress: number;
  error: string | null;
  createdAt: string;
  moodIds: string[];
};

const SOURCE: Record<Clip["source"], string> = { upload: "Uploaded", watched: "Watched folder", pexels: "Pexels", pixabay: "Pixabay", youtube: "YouTube" };
export const busy = (c: Clip) => c.status === "queued" || c.status === "running" || c.busyCount > 0;

export function ClipLibrary({ moods, reloadMoods }: { moods: Mood[]; reloadMoods: () => void }) {
  const router = useRouter();
  const [clips, setClips] = useState<Clip[] | null>(null);
  // ?search=…&mood=<id>|untagged: the filters stay in the address (?q= is the stock search's).
  const [filters, setFilters] = useUrlFilters(["search", "mood"] as const);
  const filter = filters.mood ?? "all"; // "all" | "untagged" | mood id
  const setFilter = (f: string) => setFilters({ mood: f === "all" ? null : f });
  const search = (filters.search ?? "").trim().toLowerCase();
  const clear = () => setFilters({ search: null, mood: null });
  const [open, setOpen] = useState<Clip | null>(null);
  const [uploadFiles, setUploadFiles] = useState<File[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Cache-busting stamp for thumbnails, so a re-framed clip shows its new picture.
  const [stamp, setStamp] = useState(0);

  const load = useCallback(async () => {
    const res = await fetch("/api/clips");
    if (res.ok) setClips(await res.json());
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const anyBusy = clips?.some(busy) ?? false;
  useEffect(() => {
    if (!anyBusy) return;
    const t = setInterval(() => {
      load();
      setStamp(Date.now());
    }, 2000);
    return () => clearInterval(t);
  }, [anyBusy, load]);

  const moodName = (id: string) => moods.find((m) => m.id === id)?.name ?? "";
  const untaggedCount = clips?.filter((c) => !c.moodIds.length).length ?? 0;
  const named = (clips ?? []).filter((c) => !search || (c.name ?? "untitled").toLowerCase().includes(search));
  const shown = named.filter((c) => (filter === "all" ? true : filter === "untagged" ? !c.moodIds.length : c.moodIds.includes(filter)));
  // Each chip counts what it would show with the search on.
  const countFor = (f: string) => named.filter((c) => (f === "all" ? true : f === "untagged" ? !c.moodIds.length : c.moodIds.includes(f))).length;
  // Several clips picked at once: add or remove moods, or delete them.
  const sel = useSelection(shown.map((c) => c.id));
  const pickedClips = shown.filter((c) => sel.picked.includes(c.id));
  const [deleting, setDeleting] = useState<Clip[] | null>(null);
  const [tagging, setTagging] = useState<Clip[] | null>(null);
  const menuFor = (c: Clip): (MenuItem | false)[] => [
    { label: c.isSource ? "Open source" : "Open", icon: FolderOpen, onSelect: () => (c.isSource ? router.push(`/library/${c.id}`) : setOpen(c)) },
    c.status === "done" && { label: "Generate video", icon: Captions, href: `/lyric-video?source=${c.parentId ?? c.id}` },
    { label: "Moods…", icon: Tag, onSelect: () => setTagging([c]) },
    { label: "Delete…", icon: Trash2, destructive: true, onSelect: () => setDeleting([c]) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterBar active={!!search || filter !== "all"} onClear={clear} className="flex-1">
          <SearchField value={filters.search ?? ""} onChange={(v) => setFilters({ search: v || null })} label="Search clips" placeholder="Search by name" />
          <FilterGroup label="Mood">
            <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label="All" count={clips ? countFor("all") : undefined} />
            {/* Moods with nothing to show are left out (unless picked). */}
            {moods
              .filter((m) => !clips || filter === m.id || countFor(m.id) > 0)
              .map((m) => (
                <FilterChip key={m.id} active={filter === m.id} onClick={() => setFilter(m.id)} label={m.name} count={clips ? countFor(m.id) : m.clips} />
              ))}
            {untaggedCount > 0 && (
              <FilterChip active={filter === "untagged"} onClick={() => setFilter("untagged")} label="No mood yet" count={countFor("untagged")} warn />
            )}
          </FilterGroup>
        </FilterBar>
        <Button onClick={() => fileRef.current?.click()}>
          <Upload aria-hidden /> Upload videos
        </Button>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi"
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) setUploadFiles(files);
            e.target.value = "";
          }}
        />
      </div>

      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <FolderInput className="size-4 shrink-0" aria-hidden />
        Or drop clips into the <code className="rounded bg-secondary px-1">watch</code> folder inside the project: they show up here within a minute, ready for
        moods.
      </p>

      {clips !== null && shown.length > 0 && (
        <SelectionBar sel={sel} what="clips">
          <Button size="sm" variant="outline" onClick={() => setTagging(pickedClips)}>
            <Tag aria-hidden /> Moods
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(pickedClips)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        </SelectionBar>
      )}
      {clips === null ? (
        <ul className={CARD_GRID} role="status" aria-label="Loading clips">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i}>
              <Skeleton className="aspect-[9/16]" />
            </li>
          ))}
        </ul>
      ) : clips.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No clips yet. Upload your own, or find some in <span className="font-medium text-foreground">Find stock footage</span>.
        </div>
      ) : shown.length === 0 ? (
        <NoMatches what="clips" onClear={clear} />
      ) : (
        <ul className={CARD_GRID}>
          {shown.map((c) => (
            <li key={c.id}>
              <ClipCard
                clip={c}
                stamp={stamp}
                moodNames={c.moodIds.map(moodName)}
                onOpen={() => (c.isSource ? router.push(`/library/${c.id}`) : setOpen(c))}
                onRetry={async () => {
                  await fetch(`/api/clips/${c.id}/retry`, { method: "POST" });
                  load();
                }}
                onChange={load}
                menu={menuFor(c)}
                picked={sel.isPicked(c.id)}
                selecting={sel.count > 0}
                onSelect={(on, shift) => sel.toggle(c.id, on, shift)}
              />
            </li>
          ))}
        </ul>
      )}

      <OpenClipDialog
        open={open}
        setOpen={setOpen}
        clips={shown.filter((c) => !c.isSource)}
        moods={moods}
        onChanged={() => {
          load();
          reloadMoods();
        }}
        onSaved={() => setStamp(Date.now())}
        onCut={() => open && router.push(`/library/${open.id}`)}
      />
      {tagging && (
        <BulkMoodsDialog
          clips={tagging}
          moods={moods}
          onClose={() => setTagging(null)}
          onDone={() => {
            setTagging(null);
            sel.clear();
            load();
            reloadMoods();
          }}
        />
      )}
      {deleting && (
        <BulkDeleteDialog
          clips={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            sel.clear();
            load();
            reloadMoods();
          }}
        />
      )}
      {uploadFiles && (
        <UploadDialog
          files={uploadFiles}
          moods={moods}
          onClose={() => setUploadFiles(null)}
          onPartial={load}
          onDone={() => {
            setUploadFiles(null);
            load();
            reloadMoods();
          }}
        />
      )}
    </div>
  );
}

export function ClipCard({
  clip,
  stamp,
  moodNames,
  onOpen,
  onRetry,
  onChange,
  menu,
  picked,
  selecting,
  onSelect,
}: {
  clip: Clip;
  stamp: number;
  moodNames: string[];
  onOpen: () => void;
  onRetry: () => void;
  /** Given: the card shows Pause / Stop while it downloads or converts (Library; a source's pieces are paused together). */
  onChange?: () => void;
  menu?: (MenuItem | false)[];
  picked?: boolean;
  selecting?: boolean;
  onSelect?: (on: boolean, shift: boolean) => void;
}) {
  const { hover, props: hoverProps } = useHover();
  const ready = clip.status === "done";
  const source = clip.isSource;
  const controls = onChange && (clip.status === "queued" || clip.status === "running" || clip.status === "paused");
  const length = source ? clip.originalDurationMs : clip.durationMs;
  return (
    <AssetCard
      onOpen={onOpen}
      openLabel={`${source ? "Open source" : "Open clip"} ${clip.name ?? ""}`}
      stack={source}
      hoverProps={hoverProps}
      picked={picked}
      selecting={selecting}
      onSelect={onSelect}
      menu={menu}
      title={clip.name ?? "Untitled"}
      meta={ready && length ? formatMs(length).split(".")[0] : undefined}
      media={
        <>
          {ready && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/clips/${clip.id}/thumb?v=${stamp}-${clip.version}`} alt="" className="absolute inset-0 size-full object-cover" />
          )}
          {ready && hover && !source && (
            <video src={`/api/clips/${clip.id}/file?v=${clip.version}`} className="absolute inset-0 size-full object-cover" autoPlay muted loop playsInline />
          )}
          {source && ready && (
            <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">
              {clip.busyCount > 0 ? <Spinner className="size-3" aria-hidden /> : <Layers className="size-3" aria-hidden />}
              {clip.busyCount > 0 ? `${clip.readyCount}/${clip.clipCount} clips` : `${clip.clipCount} clip${clip.clipCount === 1 ? "" : "s"}`}
            </span>
          )}
          {!ready && busy(clip) && (
            <div className="absolute inset-0 flex flex-col justify-end gap-2 bg-zinc-900 p-3 text-white">
              <Badge variant="info" className="gap-1.5 self-start">
                <Spinner className="size-3" aria-hidden /> {clip.status === "queued" ? "Waiting" : "Processing"}
              </Badge>
              <Progress value={clip.progress * 100} className="[&_[role=progressbar]]:bg-white/20">
                <ProgressLabel className="text-xs font-normal text-white/80">
                  {source
                    ? "Downloading, then cutting"
                    : clip.source === "pexels" || clip.source === "pixabay" || clip.source === "youtube"
                      ? "Downloading and converting"
                      : "Converting"}
                </ProgressLabel>
                <ProgressValue className="text-xs text-white/80" />
              </Progress>
            </div>
          )}
          {clip.status === "paused" && (
            <div className="absolute inset-0 flex flex-col justify-end gap-2 bg-zinc-900 p-3 text-white">
              <Badge variant="warning" className="gap-1.5 self-start">
                <Pause className="size-3" aria-hidden /> Paused
              </Badge>
              <Progress value={(source ? Math.min(clip.progress / 0.4, 1) : clip.progress) * 100} className="[&_[role=progressbar]]:bg-white/20">
                <ProgressLabel className="text-xs font-normal text-white/80">{clip.hasOriginal ? "Conversion paused" : "Download paused"}</ProgressLabel>
                <ProgressValue className="text-xs text-white/80" />
              </Progress>
            </div>
          )}
          {clip.status === "failed" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-900 p-3 text-center text-xs text-white">
              <AlertTriangle className="size-5 text-amber-400" aria-hidden />
              <span className="line-clamp-4">{clip.error ?? "Processing failed."}</span>
            </div>
          )}
        </>
      }
      status={
        clip.status === "failed" ? (
          <Button size="sm" variant="outline" className="mt-1 w-full" onClick={onRetry}>
            <RotateCcw aria-hidden /> Try again
          </Button>
        ) : controls ? (
          <DownloadControls clip={clip} percent={(source ? Math.min(clip.progress / 0.4, 1) : clip.progress) * 100} onChange={onChange} size="xs" />
        ) : (
          <span className="flex min-h-5 flex-wrap gap-1">
            {moodNames.length ? (
              moodNames.map((n) => (
                <span key={n} className="rounded-full bg-secondary px-2 py-0.5 text-foreground">
                  {n}
                </span>
              ))
            ) : (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-900">No mood yet</span>
            )}
          </span>
        )
      }
    />
  );
}

function neighbours(list: Clip[], open: Clip, setOpen: (c: Clip) => void, onChanged: () => void) {
  const i = list.findIndex((c) => c.id === open.id);
  if (i < 0) return undefined;
  return {
    prev: i > 0 ? () => setOpen(list[i - 1]) : undefined,
    next: i < list.length - 1 ? () => setOpen(list[i + 1]) : undefined,
    position: i + 1,
    total: list.length,
    onChanged,
  };
}

/**
 * The clip dialog for the clip that's open in a list (Library, a source's page): closes, reloads after saving
 * (`onChanged`, then `onSaved`), and steps through `clips` with previous / next.
 */
export function OpenClipDialog({
  open,
  setOpen,
  clips,
  moods,
  onChanged,
  onSaved,
  onCut,
}: {
  open: Clip | null;
  setOpen: (c: Clip | null) => void;
  clips: Clip[];
  moods: Mood[];
  /** The clips or moods may have changed: reload them. */
  onChanged: () => void;
  onSaved?: () => void;
  onCut?: () => void;
}) {
  if (!open) return null;
  return (
    <ClipDialog
      key={open.id}
      clip={open}
      moods={moods}
      onClose={() => setOpen(null)}
      onSaved={() => {
        setOpen(null);
        onChanged();
        onSaved?.();
      }}
      onCut={onCut}
      nav={neighbours(clips, open, setOpen, onChanged)}
    />
  );
}

function ClipDialog({
  clip,
  moods,
  onClose,
  onSaved,
  onCut,
  nav,
}: {
  clip: Clip;
  moods: Mood[];
  onClose: () => void;
  onSaved: () => void;
  /** After cutting: the clip is now a source. */
  onCut?: () => void;
  /**
   * Previous / next clip in the list the dialog was opened from (arrows on the player, ← / →, and the buttons
   * under the details). Unsaved changes are saved first; `onChanged` then refreshes the list behind the dialog.
   */
  nav?: { prev?: () => void; next?: () => void; position: number; total: number; onChanged: () => void };
}) {
  const { selected, newNames, picker } = useMoodChoice(clip.moodIds);
  const [framing, setFraming] = useState<Framing>({ fit: clip.fit, cropX: clip.cropX, cropY: clip.cropY, zoom: clip.zoom });
  const initialTrim = trimOf(clip);
  const [trim, setTrim] = useState<Trim>({ start: initialTrim.start, end: initialTrim.end });
  const [tab, setTab] = useState<"moods" | "trim" | "crop">("moods");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cutting, setCutting] = useState(false);
  const router = useRouter();
  const clipVideo = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(clipVideo);
  const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
  const reframed = framing.fit !== clip.fit || !near(framing.cropX, clip.cropX) || !near(framing.cropY, clip.cropY) || !near(framing.zoom, clip.zoom);
  const retrimmed = trim.start !== initialTrim.start || trim.end !== initialTrim.end;
  const reconvert = reframed || retrimmed;
  // Trim and crop need the original file, kept for every clip the app converted itself.
  const editable = clip.status === "done" && !clip.isSource && !!clip.originalWidth;

  const dirty = reconvert || newNames.length > 0 || selected.length !== clip.moodIds.length || selected.some((m) => !clip.moodIds.includes(m));

  async function persist() {
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/clips/${clip.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        moodIds: selected,
        moodNames: newNames,
        ...(reframed ? framing : {}),
        ...(retrimmed ? { cutStartMs: trim.start, cutEndMs: trim.end } : {}),
      }),
    });
    setSaving(false);
    if (!res.ok) setError((await res.json().catch(() => null))?.error ?? "Could not save the clip.");
    return res.ok;
  }

  async function save() {
    if (await persist()) onSaved();
  }

  /** Move to the previous or next clip, saving this one's changes first (it stays put if saving fails). */
  async function go(to: (() => void) | undefined) {
    if (!to || saving) return;
    if (dirty) {
      if (!(await persist())) return;
      toast({ title: `"${clip.name ?? "Clip"}" saved` });
      nav?.onChanged();
    }
    to();
  }

  /** On to the lyric-video maker with this video picked (a piece uses the video it was cut from); saves changes first. */
  async function makeLyricVideo() {
    if (dirty && !(await persist())) return;
    router.push(`/lyric-video?source=${clip.parentId ?? clip.id}`);
  }

  async function remove() {
    const res = await fetch(`/api/clips/${clip.id}`, { method: "DELETE" });
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not delete the clip.");
    onSaved();
  }

  if (cutting)
    return (
      <Dialog open onClose={onClose} title={`Cut “${clip.name ?? "clip"}” into clips`} className="w-[min(46rem,calc(100vw-2rem))]">
        <CutClip clip={clip} onBack={() => setCutting(false)} onDone={onCut ?? onSaved} />
      </Dialog>
    );

  return (
    <Dialog open onClose={onClose} title={clip.name ?? "Clip"} className="w-[min(68rem,calc(100vw-2rem))]">
      <div className="flex flex-wrap items-start gap-6">
        {/* As tall as the window allows, at 9:16. */}
        {clip.status === "done" ? (
          <div className="flex shrink-0 flex-col gap-2 self-start">
          <PlayerSurface
            target={clipVideo}
            className="shrink-0"
            onPrev={nav?.prev ? () => go(nav.prev) : undefined}
            onNext={nav?.next ? () => go(nav.next) : undefined}
            prevLabel="Previous clip"
            nextLabel="Next clip"
          >
            {/* Played from the original, with its sound (the converted clip is silent), looping the chosen part with the
                chosen crop: unsaved trim or crop changes show straight away. Clips without an original play as they are. */}
            {editable ? (
              <ClipPreview
                clipId={clip.id}
                width={clip.originalWidth!}
                height={clip.originalHeight!}
                framing={framing}
                trim={trim}
                video={clipVideo}
                unsaved={reconvert}
                className="block aspect-[9/16] h-[min(68vh,42rem)] max-w-[calc(100vw-4rem)] rounded-lg border"
              />
            ) : (
              <video
                ref={clipVideo}
                src={`/api/clips/${clip.id}/file?v=${clip.version}`}
                className="block aspect-[9/16] h-[min(68vh,42rem)] max-w-[calc(100vw-4rem)] rounded-lg border bg-black object-cover"
                autoPlay
                muted
                loop
                playsInline
              />
            )}
          </PlayerSurface>
          <MediaControls target={clipVideo} range={editable ? trim : undefined} />
          </div>
        ) : (
          <div className="flex aspect-[9/16] h-[min(68vh,42rem)] shrink-0 items-center justify-center self-start rounded-lg border bg-zinc-900 text-sm text-white/70">
            Not ready yet
          </div>
        )}
        <div className="flex min-w-60 flex-1 flex-col gap-5">
          {nav && nav.total > 1 && (
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-secondary/40 p-1">
              <Button variant="ghost" size="sm" onClick={() => go(nav.prev)} disabled={!nav.prev || saving}>
                <ChevronLeft aria-hidden /> Previous
              </Button>
              <span className="text-center text-xs tabular-nums text-muted-foreground">
                Clip {nav.position} of {nav.total}
                {dirty && <span className="block">Changes save when you move on</span>}
              </span>
              <Button variant="ghost" size="sm" onClick={() => go(nav.next)} disabled={!nav.next || saving}>
                Next <ChevronRight aria-hidden />
              </Button>
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">From</dt>
            <dd>
              {SOURCE[clip.source]}
              {clip.author && (
                <>
                  {" · "}
                  {clip.authorUrl ? (
                    <a href={clip.authorUrl} target="_blank" rel="noreferrer" className="underline">
                      {clip.author}
                    </a>
                  ) : (
                    clip.author
                  )}
                </>
              )}
              {clip.sourceUrl && (
                <a href={clip.sourceUrl} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 text-muted-foreground underline">
                  page <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
            </dd>
            {clip.originalWidth && (
              <>
                <dt className="text-muted-foreground">Original</dt>
                <dd className="tabular-nums">
                  {clip.originalWidth} × {clip.originalHeight}
                  {(clip.originalDurationMs ?? clip.durationMs) ? ` · ${formatMs(clip.originalDurationMs ?? clip.durationMs).split(".")[0]}` : ""}
                </dd>
              </>
            )}
            {clip.cutStartMs != null && clip.cutEndMs != null && (
              <>
                <dt className="text-muted-foreground">Part</dt>
                <dd className="tabular-nums">
                  {formatMs(clip.cutStartMs).split(".")[0]}–{formatMs(clip.cutEndMs).split(".")[0]} of the original
                </dd>
              </>
            )}
          </dl>
          {editable && (
            <Segmented
              label="Edit"
              value={tab}
              onChange={setTab}
              options={[
                { value: "moods", label: "Moods" },
                { value: "trim", label: retrimmed ? "Trim •" : "Trim" },
                { value: "crop", label: reframed ? "Crop •" : "Crop" },
              ]}
            />
          )}
          {tab === "moods" || !editable ? (
            <MoodPicker moods={moods} {...picker} />
          ) : tab === "trim" ? (
            <TrimEditor clipId={clip.id} lengthMs={initialTrim.length} value={trim} onChange={setTrim} />
          ) : (
            <FramingEditor
              image={`/api/clips/${clip.id}/frame?v=${clip.version}`}
              width={clip.originalWidth}
              height={clip.originalHeight}
              value={framing}
              onChange={setFraming}
            />
          )}
          {reconvert && (
            <p className="text-xs text-muted-foreground">
              Saving updates this clip: it&apos;s made again from its original
              {retrimmed && reframed ? " with the new part and crop" : retrimmed ? " with the new part" : " with the new crop"}, in place of the current one (no
              new clip is added). That takes a moment. Videos you&apos;ve already made don&apos;t change.
            </p>
          )}
        </div>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      {confirmDelete ? (
        <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-950">
          <p>
            Delete this clip and its files? Videos already made keep it (it&apos;s part of their MP4), but it won&apos;t be used again. This can&apos;t be
            undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={remove}>
              <Trash2 aria-hidden /> Delete clip
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={clip.status === "running"}>
              <Trash2 aria-hidden /> Delete
            </Button>
            {clip.status === "done" && !!(clip.parentId || clip.originalDurationMs || clip.durationMs) && (
              <Button variant="outline" onClick={makeLyricVideo} disabled={saving} title={clip.parentId ? "Uses the video this clip was cut from" : undefined}>
                <Clapperboard aria-hidden /> Make a lyric video
              </Button>
            )}
            {clip.status === "done" && !clip.parentId && (
              <Button variant="outline" onClick={() => setCutting(true)}>
                <Scissors aria-hidden /> Cut into clips…
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : reconvert ? "Save and update the clip" : "Save"}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Upload video files as sources, with moods for the clips cut from them. Also used by the setup guide. */
export function UploadDialog({
  files,
  moods,
  onClose,
  onDone,
  onPartial,
}: {
  files: File[];
  moods: Mood[];
  onClose: () => void;
  onDone: () => void;
  /** Some files were uploaded before one failed: refresh the list behind the dialog. */
  onPartial?: () => void;
}) {
  const { selected, newNames, picker } = useMoodChoice();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const total = files.reduce((n, f) => n + f.size, 0);

  const problem = files.map((f) => uploadProblem(f.name, f.size)).find(Boolean) ?? null;

  /** Send one file as the request body (streamed to disk by the server); resolves with an error message or null. */
  function send(file: File, onBytes: (loaded: number) => void) {
    const q = new URLSearchParams({ name: file.name });
    selected.forEach((id) => q.append("moodIds", id));
    newNames.forEach((n) => q.append("moodNames", n));
    // XMLHttpRequest, because fetch can't report upload progress.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/clips?${q}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    return new Promise<string | null>((resolve) => {
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve(null);
        try {
          resolve(JSON.parse(xhr.responseText).error ?? "The upload failed.");
        } catch {
          resolve(`"${file.name}" didn't upload.`);
        }
      };
      xhr.onerror = () => resolve(`"${file.name}" didn't upload: the connection to the app was lost.`);
      xhr.send(file);
    });
  }

  async function upload() {
    if (problem) return;
    setError(null);
    setProgress(0);
    let before = 0;
    for (const [i, file] of files.entries()) {
      const failed = await send(file, (loaded) => setProgress((before + loaded) / total));
      if (failed) {
        setProgress(null);
        // The ones before it are in the Library already.
        setError(i ? `${failed} The first ${i} ${i === 1 ? "video was" : "videos were"} uploaded.` : failed);
        if (i) onPartial?.();
        return;
      }
      before += file.size;
    }
    onDone();
  }

  return (
    <Dialog open onClose={() => progress === null && onClose()} title={`Upload ${files.length} video${files.length === 1 ? "" : "s"}`}>
      <ul className="max-h-32 overflow-y-auto text-sm text-muted-foreground">
        {files.map((f) => (
          <li key={f.name + f.size}>
            {f.name} <span className="tabular-nums">· {(f.size / 1024 / 1024).toFixed(1)} MB</span>
          </li>
        ))}
      </ul>
      <MoodPicker label="Moods for these videos and the clips cut from them (you can change them later)" moods={moods} {...picker} />
      {progress !== null && (
        <Progress value={progress * 100}>
          <ProgressLabel className="font-normal text-muted-foreground">Uploading {(total / 1024 / 1024).toFixed(0)} MB…</ProgressLabel>
          <ProgressValue />
        </Progress>
      )}
      {(error ?? (progress === null && problem)) && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error ?? problem}</p>}
      <p className="text-xs text-muted-foreground">
        Each video becomes a source: a page in the Library keeping the whole video. Once it&apos;s ready, cut clips from it, several at once or one
        exact part. Square and horizontal videos are cropped to the centre at first; each clip&apos;s crop can be changed.
      </p>
      <div className="flex justify-end gap-2 border-t pt-4">
        <Button variant="outline" onClick={onClose} disabled={progress !== null}>
          Cancel
        </Button>
        <Button onClick={upload} disabled={progress !== null || !!problem}>
          <Upload aria-hidden /> Upload
        </Button>
      </div>
    </Dialog>
  );
}

const clipsWord = (n: number) => `${n} clip${n === 1 ? "" : "s"}`;

/** Add moods to, or take them off, the picked clips (each keeps its other moods). */
function BulkMoodsDialog({ clips, moods, onClose, onDone }: { clips: Clip[]; moods: Mood[]; onClose: () => void; onDone: () => void }) {
  const [chosen, setChosen] = useState<string[]>(() => (clips.length === 1 ? clips[0].moodIds : []));
  const [busyNow, setBusyNow] = useState(false);
  const one = clips.length === 1;
  async function apply(change: (current: string[]) => string[]) {
    setBusyNow(true);
    let failed = 0;
    for (const c of clips) {
      const res = await fetch(`/api/clips/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moodIds: change(c.moodIds) }),
      }).catch(() => null);
      if (!res?.ok) failed++;
    }
    setBusyNow(false);
    toast(
      failed
        ? { title: `Moods changed on ${clipsWord(clips.length - failed)}`, description: `${clipsWord(failed)} couldn't be changed.`, variant: "error" }
        : { title: one ? "Moods saved" : `Moods changed on ${clipsWord(clips.length)}` },
    );
    onDone();
  }
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <Dialog open onClose={onClose} title={one ? `Moods of “${clips[0].name ?? "clip"}”` : `Moods for ${clipsWord(clips.length)}`}>
      {moods.length === 0 ? (
        <p className="text-sm text-muted-foreground">No moods yet: add one from a clip first.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {moods.map((m) => (
            <FilterChip key={m.id} active={chosen.includes(m.id)} onClick={() => toggle(m.id)} label={m.name} />
          ))}
        </div>
      )}
      {!one && <p className="text-sm text-muted-foreground">Each clip keeps its other moods.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {one ? (
          <Button disabled={busyNow} onClick={() => apply(() => chosen)}>
            Save moods
          </Button>
        ) : (
          <>
            <Button variant="outline" disabled={busyNow || !chosen.length} onClick={() => apply((m) => m.filter((x) => !chosen.includes(x)))}>
              Remove from {clipsWord(clips.length)}
            </Button>
            <Button disabled={busyNow || !chosen.length} onClick={() => apply((m) => [...new Set([...m, ...chosen])])}>
              Add to {clipsWord(clips.length)}
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Delete the picked clips; a source takes its clips with it. Ones still processing are kept. */
function BulkDeleteDialog({ clips, onClose, onDone }: { clips: Clip[]; onClose: () => void; onDone: () => void }) {
  const [busyNow, setBusyNow] = useState(false);
  const sources = clips.filter((c) => c.isSource);
  const inside = sources.reduce((n, c) => n + c.clipCount, 0);
  const working = clips.filter(busy).length;
  const one = clips.length === 1;
  async function remove() {
    setBusyNow(true);
    let gone = 0;
    for (const c of clips) {
      const res = await fetch(`/api/clips/${c.id}`, { method: "DELETE" }).catch(() => null);
      if (res?.ok) gone++;
    }
    setBusyNow(false);
    const kept = clips.length - gone;
    toast({ title: one ? "Deleted" : `${gone} deleted`, description: kept ? `${kept} still processing, so kept: try again when it's done.` : undefined });
    onDone();
  }
  return (
    <Dialog open onClose={onClose} title={one ? `Delete “${clips[0].name ?? "clip"}”?` : `Delete ${clips.length} items?`}>
      <ul className="list-disc pl-5 text-sm text-muted-foreground">
        {sources.length > 0 && (
          <li>
            {sources.length === 1 && one ? "This source's" : `The ${sources.length} source${sources.length === 1 ? "'s" : "s'"}`} {clipsWord(inside)} go with{" "}
            {sources.length === 1 ? "it" : "them"}. To keep the clips, delete the source from its own page instead.
          </li>
        )}
        <li>Videos already made keep their footage; new videos can&apos;t use {one ? "it" : "these"} any more.</li>
        {working > 0 && <li>{clipsWord(working)} still processing can&apos;t be deleted yet and will be kept.</li>}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Keep {one ? "it" : "them"}
        </Button>
        <Button variant="destructive" disabled={busyNow} onClick={remove}>
          Delete{one ? "" : ` ${clips.length}`}
        </Button>
      </div>
    </Dialog>
  );
}
