"use client";

import { AlertTriangle, ExternalLink, FolderInput, Layers, RotateCcw, Scissors, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn, formatMs } from "@/lib/utils";
import { PlayerSurface } from "@/components/player-surface";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { CutClip } from "./cut-clip";
import { FramingEditor, type Framing } from "./framing-editor";
import { MoodPicker, type Mood } from "./mood-picker";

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
  status: "queued" | "running" | "done" | "failed";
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
  const [filter, setFilter] = useState<string>("all"); // "all" | "untagged" | mood id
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
  const shown = (clips ?? []).filter((c) => (filter === "all" ? true : filter === "untagged" ? !c.moodIds.length : c.moodIds.includes(filter)));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show clips" className="flex flex-wrap gap-1.5">
          <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label="All" count={clips?.length} />
          {moods.map((m) => (
            <FilterChip key={m.id} active={filter === m.id} onClick={() => setFilter(m.id)} label={m.name} count={m.clips} />
          ))}
          {untaggedCount > 0 && <FilterChip active={filter === "untagged"} onClick={() => setFilter("untagged")} label="No mood yet" count={untaggedCount} warn />}
        </div>
        <Button onClick={() => fileRef.current?.click()}>
          <Upload aria-hidden /> Upload clips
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
        Or drop clips into the <code className="rounded bg-secondary px-1">watch</code> folder inside the project: they show up here within a minute, ready for moods.
      </p>

      {clips === null ? (
        <p className="text-sm text-muted-foreground">Loading clips…</p>
      ) : clips.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No clips yet. Upload your own, or find some in <span className="font-medium text-foreground">Find stock footage</span>.
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {shown.map((c) => (
            <li key={c.id}>
              <ClipCard clip={c} stamp={stamp} moodNames={c.moodIds.map(moodName)} onOpen={() => (c.isSource ? router.push(`/library/${c.id}`) : setOpen(c))} onRetry={async () => {
                await fetch(`/api/clips/${c.id}/retry`, { method: "POST" });
                load();
              }} />
            </li>
          ))}
        </ul>
      )}

      {open && (
        <ClipDialog
          clip={open}
          moods={moods}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            load();
            reloadMoods();
            setStamp(Date.now());
          }}
          onCut={() => router.push(`/library/${open.id}`)}
        />
      )}
      {uploadFiles && (
        <UploadDialog
          files={uploadFiles}
          moods={moods}
          onClose={() => setUploadFiles(null)}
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

function FilterChip({ active, onClick, label, count, warn }: { active: boolean; onClick: () => void; label: string; count?: number; warn?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-sm",
        active ? "border-primary bg-primary text-primary-foreground" : warn ? "border-amber-300 bg-amber-50 text-amber-900" : "hover:bg-secondary",
      )}
    >
      {label}
      {typeof count === "number" && <span className={cn("text-xs", active ? "opacity-70" : "text-muted-foreground")}>{count}</span>}
    </button>
  );
}

export function ClipCard({ clip, stamp, moodNames, onOpen, onRetry }: { clip: Clip; stamp: number; moodNames: string[]; onOpen: () => void; onRetry: () => void }) {
  const [hover, setHover] = useState(false);
  const ready = clip.status === "done";
  const source = clip.isSource;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
      {/* A source looks like a stack of clips. */}
      {source && (
        <>
          <div aria-hidden className="absolute inset-x-3 -top-2 h-full rounded-lg border bg-zinc-300" />
          <div aria-hidden className="absolute inset-x-1.5 -top-1 h-full rounded-lg border bg-zinc-400" />
        </>
      )}
      <button
        type="button"
        onClick={onOpen}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        aria-label={`${source ? "Open source" : "Open clip"} ${clip.name ?? ""}`}
        className="relative block aspect-[9/16] w-full overflow-hidden rounded-lg border bg-zinc-900 text-left focus-visible:outline-2"
      >
        {ready && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/clips/${clip.id}/thumb?v=${stamp}`} alt="" className="absolute inset-0 size-full object-cover" />
        )}
        {ready && hover && !source && <video src={`/api/clips/${clip.id}/file`} className="absolute inset-0 size-full object-cover" autoPlay muted loop playsInline />}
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
                {source ? "Downloading, then cutting" : clip.source === "pexels" || clip.source === "pixabay" || clip.source === "youtube" ? "Downloading and converting" : "Converting"}
              </ProgressLabel>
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
        {ready && (source ? clip.originalDurationMs : clip.durationMs) ? (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] tabular-nums text-white">
            {formatMs(source ? clip.originalDurationMs : clip.durationMs).split(".")[0]}
          </span>
        ) : null}
      </button>
      </div>
      {clip.status === "failed" ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RotateCcw aria-hidden /> Try again
        </Button>
      ) : (
        <div className="flex min-h-6 flex-wrap gap-1">
          {moodNames.length ? (
            moodNames.map((n) => (
              <span key={n} className="rounded-full bg-secondary px-2 py-0.5 text-xs">
                {n}
              </span>
            ))
          ) : (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900">No mood yet</span>
          )}
        </div>
      )}
    </div>
  );
}

export function ClipDialog({
  clip,
  moods,
  onClose,
  onSaved,
  onCut,
}: {
  clip: Clip;
  moods: Mood[];
  onClose: () => void;
  onSaved: () => void;
  /** After cutting: the clip is now a source. */
  onCut?: () => void;
}) {
  const [selected, setSelected] = useState(clip.moodIds);
  const [newNames, setNewNames] = useState<string[]>([]);
  const [framing, setFraming] = useState<Framing>({ fit: clip.fit, cropX: clip.cropX });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cutting, setCutting] = useState(false);
  const clipVideo = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(clipVideo);
  const reframed = framing.fit !== clip.fit || Math.abs(framing.cropX - clip.cropX) > 0.001;

  async function save() {
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/clips/${clip.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moodIds: selected, moodNames: newNames, ...(reframed ? framing : {}) }),
    });
    setSaving(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not save the clip.");
    onSaved();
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
          <PlayerSurface target={clipVideo} className="shrink-0 self-start">
            <video
              ref={clipVideo}
              src={`/api/clips/${clip.id}/file`}
              className="block aspect-[9/16] h-[min(68vh,42rem)] max-w-[calc(100vw-4rem)] rounded-lg border bg-black object-cover"
              autoPlay
              muted
              loop
              playsInline
              controls
            />
          </PlayerSurface>
        ) : (
          <div className="flex aspect-[9/16] h-[min(68vh,42rem)] shrink-0 items-center justify-center self-start rounded-lg border bg-zinc-900 text-sm text-white/70">
            Not ready yet
          </div>
        )}
        <div className="flex min-w-60 flex-1 flex-col gap-5">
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
                  {clip.originalDurationMs ?? clip.durationMs ? ` · ${formatMs(clip.originalDurationMs ?? clip.durationMs).split(".")[0]}` : ""}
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
          <MoodPicker
            moods={moods}
            selected={selected}
            newNames={newNames}
            onChange={(s, n) => {
              setSelected(s);
              setNewNames(n);
            }}
          />
          {clip.status === "done" && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Framing</span>
              <FramingEditor image={`/api/clips/${clip.id}/frame`} width={clip.originalWidth} height={clip.originalHeight} value={framing} onChange={setFraming} />
              {reframed && <p className="text-xs text-muted-foreground">Saving converts the clip again from its original. Videos already made keep the old framing.</p>}
            </div>
          )}
        </div>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      {confirmDelete ? (
        <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-950">
          <p>Delete this clip and its files? Videos already made keep it (it&apos;s part of their MP4), but it won&apos;t be used again. This can&apos;t be undone.</p>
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
              {saving ? "Saving…" : reframed ? "Save and convert again" : "Save"}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function UploadDialog({ files, moods, onClose, onDone }: { files: File[]; moods: Mood[]; onClose: () => void; onDone: () => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [newNames, setNewNames] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const total = files.reduce((n, f) => n + f.size, 0);

  function upload() {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    selected.forEach((id) => form.append("moodIds", id));
    newNames.forEach((n) => form.append("moodNames", n));
    // XMLHttpRequest, because fetch can't report upload progress.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/clips");
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return onDone();
      setProgress(null);
      try {
        setError(JSON.parse(xhr.responseText).error);
      } catch {
        setError("The upload failed.");
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("The upload failed.");
    };
    setError(null);
    setProgress(0);
    xhr.send(form);
  }

  return (
    <Dialog open onClose={() => progress === null && onClose()} title={`Upload ${files.length} clip${files.length === 1 ? "" : "s"}`}>
      <ul className="max-h-32 overflow-y-auto text-sm text-muted-foreground">
        {files.map((f) => (
          <li key={f.name + f.size}>
            {f.name} <span className="tabular-nums">· {(f.size / 1024 / 1024).toFixed(1)} MB</span>
          </li>
        ))}
      </ul>
      <MoodPicker
        label="Moods for these clips (you can change them later)"
        moods={moods}
        selected={selected}
        newNames={newNames}
        onChange={(s, n) => {
          setSelected(s);
          setNewNames(n);
        }}
      />
      {progress !== null && (
        <Progress value={progress * 100}>
          <ProgressLabel className="font-normal text-muted-foreground">Uploading {(total / 1024 / 1024).toFixed(0)} MB…</ProgressLabel>
          <ProgressValue />
        </Progress>
      )}
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      <p className="text-xs text-muted-foreground">Square and horizontal clips are cropped to the centre at first; open a clip afterwards to change its framing.</p>
      <div className="flex justify-end gap-2 border-t pt-4">
        <Button variant="outline" onClick={onClose} disabled={progress !== null}>
          Cancel
        </Button>
        <Button onClick={upload} disabled={progress !== null}>
          <Upload aria-hidden /> Upload
        </Button>
      </div>
    </Dialog>
  );
}
