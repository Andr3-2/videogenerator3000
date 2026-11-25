"use client";

import { ArrowLeft, Scissors } from "lucide-react";
import { useRef, useState } from "react";
import { Segmented } from "@/components/captions/controls";
import { TimeInput } from "@/components/time-input";
import { Button } from "@/components/ui/button";
import { pieces } from "@/lib/cut-pieces";
import { cn, formatMs } from "@/lib/utils";
import type { Clip } from "./clip-library";

const short = (ms: number) => formatMs(ms).split(".")[0];

/** Choose a part of a clip's original and cut it into 5, 10 or 15 s clips. Shown inside the clip dialog. */
export function CutClip({ clip, onBack, onDone }: { clip: Clip; onBack: () => void; onDone: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [lengthMs, setLengthMs] = useState<number | null>(clip.originalDurationMs);
  const [playable, setPlayable] = useState(true);
  const [startS, setStartS] = useState(0);
  const [endS, setEndS] = useState(clip.originalDurationMs ? Math.floor(clip.originalDurationMs / 1000) : 60);
  const [pieceS, setPieceS] = useState<"5" | "10" | "15">("10");
  const [playhead, setPlayhead] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const maxS = lengthMs ? Math.floor(lengthMs / 1000) : undefined;
  const from = Math.min(startS, endS) * 1000;
  const to = Math.max(startS, endS) * 1000;
  const parts = pieces(from, to, Number(pieceS) * 1000);
  const full = parts.filter(([a, b]) => b - a === Number(pieceS) * 1000).length;
  const last = parts.length > full ? parts[parts.length - 1] : null;
  const dropped = parts.length ? to - parts[parts.length - 1][1] : 0;
  const total = lengthMs ?? Math.max(to, 1000);
  const pct = (ms: number) => `${Math.min(100, (ms / total) * 100)}%`;

  function seek(ms: number) {
    const v = video.current;
    if (!v) return;
    v.currentTime = ms / 1000;
    v.play().catch(() => undefined);
  }

  async function cut() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/clips/${clip.id}/cut`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startMs: from, endMs: to, pieceMs: Number(pieceS) * 1000, originalDurationMs: lengthMs ?? undefined }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not cut the clip.");
    onDone();
  }

  return (
    <div className="flex flex-col gap-4">
      {playable ? (
        <video
          ref={video}
          src={`/api/clips/${clip.id}/original`}
          controls
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setLengthMs(Math.round(d * 1000));
              if (!clip.originalDurationMs) setEndS(Math.floor(d));
            }
          }}
          onTimeUpdate={(e) => setPlayhead(e.currentTarget.currentTime * 1000)}
          onError={() => setPlayable(false)}
          className="max-h-[22rem] w-full rounded-lg border bg-black object-contain"
          style={clip.originalWidth && clip.originalHeight ? { aspectRatio: `${clip.originalWidth} / ${clip.originalHeight}` } : undefined}
        />
      ) : (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm">
          This browser can&apos;t play the original&apos;s format, so type the times instead.
          {!lengthMs && " Its length isn't known yet: convert the clip again (change its framing and save) and the app will measure it."}
        </p>
      )}

      {/* The whole original, with the chosen part and where each piece starts. Click a piece to play it. */}
      <div className="relative h-9 overflow-hidden rounded-md border bg-secondary" aria-hidden>
        <div className="absolute inset-y-0 bg-primary/15" style={{ left: pct(from), width: `calc(${pct(to)} - ${pct(from)})` }} />
        {parts.map(([a, b], i) => (
          <button
            key={a}
            type="button"
            tabIndex={-1}
            onClick={() => seek(a)}
            title={`Clip ${i + 1}: ${short(a)}–${short(b)}`}
            className={cn("absolute inset-y-1 rounded-sm border border-primary/60 hover:bg-primary/30", i % 2 ? "bg-primary/25" : "bg-primary/10")}
            style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)} - 2px)` }}
          />
        ))}
        {playable && <div className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: pct(playhead) }} />}
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Start</span>
          <div className="flex gap-1.5">
            <TimeInput label="Start (minutes:seconds)" seconds={startS} max={maxS} onChange={setStartS} />
            {playable && (
              <Button variant="outline" size="sm" className="h-9" onClick={() => setStartS(Math.floor(playhead / 1000))}>
                Use playhead
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">End</span>
          <div className="flex gap-1.5">
            <TimeInput label="End (minutes:seconds)" seconds={endS} max={maxS} onChange={setEndS} />
            {playable && (
              <Button variant="outline" size="sm" className="h-9" onClick={() => setEndS(Math.ceil(playhead / 1000))}>
                Use playhead
              </Button>
            )}
          </div>
        </div>
        <div className="min-w-56 flex-1">
          <Segmented
            label="Each clip"
            value={pieceS}
            onChange={setPieceS}
            options={[
              { value: "5", label: "5 s" },
              { value: "10", label: "10 s" },
              { value: "15", label: "15 s" },
            ]}
          />
        </div>
      </div>

      <p className="text-sm">
        {parts.length === 0 ? (
          <span className="text-muted-foreground">Choose a part at least 3 seconds long.</span>
        ) : (
          <>
            {short(from)}–{short(to)} makes <strong>{parts.length}</strong> clip{parts.length === 1 ? "" : "s"}
            {full > 0 && ` (${full} of ${pieceS} s`}
            {last && `${full > 0 ? ", and" : " ("} one of ${Math.round((last[1] - last[0]) / 1000)} s`}
            {(full > 0 || last) && ")"}. They get {clip.isSource ? "this source" : "this clip"}&apos;s moods and framing.
            {dropped > 0 && <span className="text-muted-foreground"> The last {Math.round(dropped / 100) / 10} s is too short to keep.</span>}
          </>
        )}
      </p>

      <p className="text-xs text-muted-foreground">
        {clip.isSource
          ? "The new clips are added to this source. Parts already cut aren't made twice."
          : "This clip becomes a source: a page in the Library holding the new clips. Videos use the clips, not the source."}
      </p>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft aria-hidden /> Back
        </Button>
        <Button onClick={cut} disabled={busy || parts.length === 0}>
          <Scissors aria-hidden /> {busy ? "Cutting…" : `Cut into ${parts.length} clip${parts.length === 1 ? "" : "s"}`}
        </Button>
      </div>
    </div>
  );
}
