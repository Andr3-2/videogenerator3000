"use client";

import { Film, Scissors, Search, TriangleAlert, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { busy, UploadDialog, type Clip } from "@/components/library/clip-library";
import { CutClip } from "@/components/library/cut-clip";
import type { Mood } from "@/components/library/mood-picker";
import { StockBrowser } from "@/components/library/stock-browser";
import { WatchedFolder } from "@/components/settings/settings-view";
import { refreshStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

// The setup guide's clips step, done without leaving the guide: upload videos (and cut them into clips here), or keep
// stock footage. The Library has the same pieces with more around them.

export function ClipsStep({ ready }: { ready: number }) {
  const [tab, setTab] = useState<"upload" | "stock">("upload");
  const [items, setItems] = useState<Clip[] | null>(null);
  const [moods, setMoods] = useState<Mood[]>([]);
  const [files, setFiles] = useState<File[] | null>(null);
  const [cutting, setCutting] = useState<Clip | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [c, m] = await Promise.all([fetch("/api/clips"), fetch("/api/moods")]);
    if (c.ok) setItems(await c.json());
    if (m.ok) setMoods(await m.json());
    refreshStatus();
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  // Follow downloads, conversions and cutting every 2 s while any is going.
  const working = items?.some(busy) ?? false;
  useEffect(() => {
    if (!working) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [working, load]);

  return (
    <div className="flex flex-col gap-4 text-sm">
      <p>
        {ready ? (
          <>
            You have <strong>{ready}</strong> clip{ready === 1 ? "" : "s"} ready. More variety makes batches look less repetitive: 20 or more is a good start.
          </>
        ) : (
          "Videos are cut from clips: short vertical pieces of footage, tagged with moods. Upload your own videos and cut them into clips, or keep free stock footage."
        )}
      </p>

      <div role="tablist" aria-label="Where clips come from" className="flex gap-1 self-start rounded-lg border bg-card p-1">
        {(
          [
            ["upload", Upload, "Your videos"],
            ["stock", Search, "Stock footage"],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium",
              tab === id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden /> {label}
          </button>
        ))}
      </div>

      {tab === "upload" ? (
        <div className="flex flex-col gap-3">
          <input
            ref={input}
            type="file"
            multiple
            accept=".mp4,.mov,.m4v,.webm,.mkv,.avi,video/*"
            className="hidden"
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = "";
              if (picked.length) setFiles(picked);
            }}
          />
          <Button onClick={() => input.current?.click()} className="self-start">
            <Upload aria-hidden /> Upload videos
          </Button>
          <p className="text-xs text-muted-foreground">MP4, MOV, M4V, WebM, MKV or AVI, any size. Once one is ready, cut it into clips here.</p>
          <ItemList items={items} onCut={setCutting} />
          <WatchedFolder />
        </div>
      ) : (
        <StockBrowser moods={moods} initialQuery="" inSetup onKept={load} />
      )}

      {files && (
        <UploadDialog
          files={files}
          moods={moods}
          onClose={() => setFiles(null)}
          onPartial={load}
          onDone={() => {
            setFiles(null);
            load();
          }}
        />
      )}
      {cutting && (
        <Dialog open onClose={() => setCutting(null)} title="Cut into clips" className="w-[min(46rem,calc(100vw-2rem))]">
          <CutClip
            clip={cutting}
            onBack={() => setCutting(null)}
            onDone={() => {
              setCutting(null);
              load();
            }}
          />
        </Dialog>
      )}
    </div>
  );
}

/** What's in the library: each upload or stock clip, its state, and Cut into clips for a video ready to cut. */
function ItemList({ items, onCut }: { items: Clip[] | null; onCut: (c: Clip) => void }) {
  if (items === null) return <div className="h-16 animate-pulse rounded-lg bg-secondary/60" aria-hidden />;
  if (!items.length) return null;
  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card">
      {items.map((c) => {
        // Uploaded videos are sources: cut here into clips, as on their Library page.
        const canCut = c.isSource && c.status === "done" && c.busyCount === 0;
        return (
          <li key={c.id} className="flex items-center gap-3 px-3 py-2">
            <span className="relative grid aspect-[9/16] w-9 shrink-0 place-items-center overflow-hidden rounded bg-secondary">
              {c.status === "done" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/clips/${c.id}/thumb?v=${c.version}`} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
              ) : (
                <Film className="size-4 text-muted-foreground" aria-hidden />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.name ?? "Untitled"}</span>
              <span className="block text-xs text-muted-foreground">
                <ItemState clip={c} />
              </span>
            </span>
            {canCut && (
              <Button size="sm" variant={c.clipCount ? "outline" : "default"} onClick={() => onCut(c)}>
                <Scissors aria-hidden /> {c.clipCount ? "Cut more" : "Cut into clips"}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ItemState({ clip: c }: { clip: Clip }) {
  if (c.status === "failed")
    return (
      <span className="inline-flex items-center gap-1 text-red-800">
        <TriangleAlert className="size-3.5" aria-hidden /> {c.error ?? "Failed"}
      </span>
    );
  if (c.status === "queued" || c.status === "running")
    return (
      <span className="inline-flex items-center gap-1">
        <Spinner className="size-3" aria-hidden /> {c.status === "queued" ? "Waiting…" : `Processing… ${Math.round(c.progress * 100)}%`}
      </span>
    );
  if (c.status === "paused") return <>Paused</>;
  if (c.isSource)
    return c.busyCount > 0 ? (
      <span className="inline-flex items-center gap-1">
        <Spinner className="size-3" aria-hidden /> Cutting: {c.readyCount} of {c.clipCount} clips ready
      </span>
    ) : (
      <>
        {c.readyCount} clip{c.readyCount === 1 ? "" : "s"} cut from it
      </>
    );
  return <>Clip ready</>;
}
