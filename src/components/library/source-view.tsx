"use client";

import { ArrowLeft, ExternalLink, Layers, MoreHorizontal, Scissors, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EditableTitle } from "@/components/editable-title";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { formatMs } from "@/lib/utils";
import { busy, ClipCard, ClipDialog, neighbours, type Clip } from "./clip-library";
import { CutClip } from "./cut-clip";
import { MoodPicker, type Mood } from "./mood-picker";
import { PageSkeleton } from "@/components/ui/skeleton";

type Source = Clip & { clips: Clip[] };
const SITE: Record<Clip["source"], string> = { upload: "Uploaded", watched: "Watched folder", pexels: "Pexels", pixabay: "Pixabay", youtube: "YouTube" };
const short = (ms: number | null) => formatMs(ms).split(".")[0];

/** A source's page: the video it came from and every clip cut from it. */
export function SourceView({ id }: { id: string }) {
  const router = useRouter();
  const [source, setSource] = useState<Source | null | undefined>(undefined);
  const [moods, setMoods] = useState<Mood[]>([]);
  const [open, setOpen] = useState<Clip | null>(null);
  const [cutting, setCutting] = useState(false);
  const [stamp, setStamp] = useState(0);

  const load = useCallback(async () => {
    const res = await fetch(`/api/clips/${id}`);
    setSource(res.ok ? await res.json() : null);
  }, [id]);
  const loadMoods = useCallback(async () => {
    const res = await fetch("/api/moods");
    if (res.ok) setMoods(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      load();
      loadMoods();
    }, 0);
    return () => clearTimeout(t);
  }, [load, loadMoods]);

  // Poll while the source downloads or its clips convert.
  const working = source ? busy(source) || source.clips.some(busy) : false;
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => {
      load();
      setStamp(Date.now());
    }, 2000);
    return () => clearInterval(t);
  }, [working, load]);

  if (source === undefined) return <PageSkeleton tall />;
  if (source === null)
    return (
      <div className="flex flex-col items-start gap-3">
        <p>This source isn&apos;t in the library any more.</p>
        <Link href="/library" className="underline">
          Back to the Library
        </Link>
      </div>
    );

  const ready = source.status === "done";
  const moodName = (m: string) => moods.find((x) => x.id === m)?.name ?? "";
  const total = source.clips.length;
  const readyCount = source.clips.filter((c) => c.status === "done").length;
  const busyCount = source.clips.filter(busy).length;
  const failedCount = source.clips.filter((c) => c.status === "failed").length;
  const clipSeconds = source.clips.reduce((n, c) => n + ((c.cutEndMs ?? 0) - (c.cutStartMs ?? 0)), 0);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <Link href="/library" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Library
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <EditableTitle
            value={source.name ?? "Source"}
            label="Rename source"
            onSave={async (name) => {
              await fetch(`/api/clips/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
              load();
            }}
          />
          <p className="text-sm text-muted-foreground">
            {SITE[source.source]}
            {source.author && (
              <>
                {" · "}
                {source.authorUrl ? (
                  <a href={source.authorUrl} target="_blank" rel="noreferrer" className="underline">
                    {source.author}
                  </a>
                ) : (
                  source.author
                )}
              </>
            )}
            {source.sourceUrl && (
              <a href={source.sourceUrl} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 underline">
                page <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
            {source.licence === "youtube" && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">Copyrighted</span>}
            {source.licence === "creativeCommon" && <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-900">CC BY</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SourceMenu source={source} onDeleted={() => router.push("/library")} />
          <Button onClick={() => setCutting(true)} disabled={!ready}>
            <Scissors aria-hidden /> Cut more clips
          </Button>
        </div>
      </div>

      {/* Overview: how many clips this source made. */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Clips" value={String(total)} icon={<Layers className="size-4" aria-hidden />} />
        <Stat
          label="Ready"
          value={busyCount ? `${readyCount} of ${total}` : String(readyCount)}
          icon={busyCount ? <Spinner className="size-4" aria-hidden /> : undefined}
        />
        <Stat label="Footage in clips" value={short(clipSeconds)} />
        <Stat label="Original" value={source.originalDurationMs ? short(source.originalDurationMs) : "–"} />
      </dl>
      {failedCount > 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {failedCount} clip{failedCount === 1 ? "" : "s"} couldn&apos;t be made. Open {failedCount === 1 ? "it" : "them"} below and press Try again.
        </p>
      )}

      {!ready ? (
        <SourceProgress source={source} onRetry={load} />
      ) : (
        <div className="flex flex-wrap items-start gap-5 rounded-xl border bg-card p-4">
          <OriginalPreview source={source} />
          <AllMoods source={source} moods={moods} onSaved={() => (load(), loadMoods())} />
        </div>
      )}

      {total === 0 ? (
        ready && <p className="text-sm text-muted-foreground">No clips yet. Press Cut more clips to make some.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
          {source.clips.map((c) => (
            <li key={c.id}>
              <ClipCard
                clip={c}
                stamp={stamp}
                moodNames={c.moodIds.map(moodName)}
                onOpen={() => setOpen(c)}
                onRetry={async () => {
                  await fetch(`/api/clips/${c.id}/retry`, { method: "POST" });
                  load();
                }}
              />
              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                {short(c.cutStartMs)}–{short(c.cutEndMs)}
              </p>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <ClipDialog
          key={open.id}
          clip={open}
          moods={moods}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            load();
            loadMoods();
            setStamp(Date.now());
          }}
          nav={neighbours(source.clips, open, setOpen, () => {
            load();
            loadMoods();
          })}
        />
      )}
      {cutting && (
        <Dialog open onClose={() => setCutting(false)} title="Cut more clips" className="w-[min(46rem,calc(100vw-2rem))]">
          <CutClip
            clip={source}
            onBack={() => setCutting(false)}
            onDone={() => {
              setCutting(false);
              load();
            }}
          />
        </Dialog>
      )}
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function SourceProgress({ source, onRetry }: { source: Source; onRetry: () => void }) {
  if (source.status === "failed")
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <span>{source.error ?? "The download failed."}</span>
        <Button variant="outline" onClick={async () => (await fetch(`/api/clips/${source.id}/retry`, { method: "POST" }), onRetry())}>
          Try again
        </Button>
      </div>
    );
  // The worker gives the download the first 40% of a clip's bar; a source has nothing after it.
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <Progress value={Math.min(source.progress / 0.4, 1) * 100}>
        <ProgressLabel className="flex items-center gap-2 font-normal">
          <Spinner className="size-4" aria-hidden /> {source.status === "queued" ? "Waiting to download" : "Downloading the video"}
        </ProgressLabel>
        <ProgressValue />
      </Progress>
      <p className="text-xs text-muted-foreground">The clips are cut as soon as it&apos;s here. You can leave this page; it keeps going.</p>
    </div>
  );
}

function OriginalPreview({ source }: { source: Source }) {
  const ref = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(ref);
  const w = source.originalWidth ?? 16;
  const h = source.originalHeight ?? 9;
  return (
    <video
      ref={ref}
      src={`/api/clips/${source.id}/original`}
      controls
      muted
      playsInline
      preload="metadata"
      className="max-h-80 w-full max-w-md self-start rounded-lg border bg-black object-contain"
      style={{ aspectRatio: `${w} / ${h}` }}
    />
  );
}

/** Moods for every clip in the source at once (each clip can still be changed on its own). */
function AllMoods({ source, moods, onSaved }: { source: Source; moods: Mood[]; onSaved: () => void }) {
  const [selected, setSelected] = useState<string[] | null>(null);
  const [newNames, setNewNames] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const current = selected ?? source.moodIds;
  const changed = selected !== null || newNames.length > 0;

  async function save() {
    setSaving(true);
    await fetch(`/api/clips/${source.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moodIds: current, moodNames: newNames, applyToClips: true }),
    });
    setSaving(false);
    setSelected(null);
    setNewNames([]);
    onSaved();
  }

  return (
    <div className="flex min-w-64 flex-1 flex-col gap-3">
      <MoodPicker
        label="Moods for all its clips"
        moods={moods}
        selected={current}
        newNames={newNames}
        onChange={(s, n) => {
          setSelected(s);
          setNewNames(n);
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {changed && <span className="mr-auto text-xs text-muted-foreground">Replaces the moods of all {source.clips.length} clips.</span>}
        <Button variant={changed ? "default" : "outline"} onClick={save} disabled={!changed || saving}>
          {saving ? "Saving…" : "Apply to all clips"}
        </Button>
      </div>
    </div>
  );
}

/** ⋯ menu: delete the source, keeping its clips or not. */
function SourceMenu({ source, onDeleted }: { source: Source; onDeleted: () => void }) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const n = source.clips.length;

  useEffect(() => {
    if (!menu) return;
    const onClick = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  async function remove() {
    setBusyDelete(true);
    setError(null);
    const res = await fetch(`/api/clips/${source.id}?clips=${keep ? "keep" : "delete"}`, { method: "DELETE" });
    setBusyDelete(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not delete the source.");
    onDeleted();
  }

  return (
    <>
      <div ref={box} className="relative">
        <Button variant="outline" size="icon" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <MoreHorizontal aria-hidden />
        </Button>
        {menu && (
          <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-md border bg-card py-1 shadow-md">
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                setMenu(false);
                setKeep(true);
                setConfirm(true);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
            >
              <Trash2 className="size-4" aria-hidden /> Delete source…
            </button>
          </div>
        )}
      </div>
      {confirm && (
        <Dialog open onClose={() => setConfirm(false)} title="Delete this source?">
          <p className="text-sm">
            It holds <strong>{n}</strong> clip{n === 1 ? "" : "s"}. Videos already made keep their footage either way.
          </p>
          {n > 0 && (
            <div className="flex flex-col gap-2 text-sm" role="radiogroup">
              <label className="flex items-start gap-2 rounded-md border p-3">
                <input type="radio" name="keep" checked={keep} onChange={() => setKeep(true)} className="mt-0.5 accent-primary" />
                <span>
                  <span className="font-medium">Keep the clips</span> (recommended): they stay in the Library on their own, and the original video stays while
                  they use it.
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-md border p-3">
                <input type="radio" name="keep" checked={!keep} onChange={() => setKeep(false)} className="mt-0.5 accent-primary" />
                <span>
                  <span className="font-medium">Delete the clips too</span>: the source, all {n} clips and the original video are removed. This can&apos;t be
                  undone.
                </span>
              </label>
            </div>
          )}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={remove} disabled={busyDelete}>
              <Trash2 aria-hidden /> {keep && n > 0 ? "Delete source, keep clips" : n > 0 ? `Delete source and ${n} clips` : "Delete source"}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
