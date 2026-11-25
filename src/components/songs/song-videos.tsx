"use client";

import { Layers, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { formatMs } from "@/lib/utils";

type Row = {
  id: string;
  status: string;
  progress: number;
  createdAt: string;
  startMs: number;
  endMs: number;
  styleName: string | null;
  partName: string | null;
  buildId: string;
  mode: "single" | "batch";
  batchSize: number | null;
  isFavourite: boolean;
};
type Item = { kind: "single"; row: Row } | { kind: "batch"; buildId: string; rows: Row[] };

const STATUS: Record<string, string> = { queued: "Waiting", running: "Rendering", done: "Ready", failed: "Failed" };

export function SongVideos({ songId }: { songId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const res = await fetch(`/api/songs/${songId}/videos`);
      if (!stop && res.ok) setRows(await res.json());
    };
    const t = setTimeout(load, 0);
    const i = setInterval(load, 5000);
    return () => {
      stop = true;
      clearTimeout(t);
      clearInterval(i);
    };
  }, [songId]);

  // Nothing to show until the song has a video: Make a video sits at the top of the page.
  if (!rows?.length) return null;

  // A batch is one row that opens its results wall.
  const items: Item[] = [];
  for (const r of rows) {
    if (r.mode !== "batch") items.push({ kind: "single", row: r });
    else {
      const found = items.find((i) => i.kind === "batch" && i.buildId === r.buildId);
      if (found && found.kind === "batch") found.rows.push(r);
      else items.push({ kind: "batch", buildId: r.buildId, rows: [r] });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Videos</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col">
          {items.map((item) => {
            if (item.kind === "batch") {
              const r = item.rows[0];
              const ready = item.rows.filter((x) => x.status === "done").length;
              const working = item.rows.filter((x) => x.status === "queued" || x.status === "running").length;
              const starred = item.rows.filter((x) => x.isFavourite).length;
              const partCount = new Set(item.rows.map((x) => `${x.startMs}-${x.endMs}`)).size;
              return (
                <li key={item.buildId} className="border-t first:border-t-0">
                  <Link href={`/batches/${item.buildId}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm hover:bg-secondary/50">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Layers className="size-4 text-muted-foreground" aria-hidden /> Batch of {item.rows.length}
                    </span>
                    <span className="tabular-nums">
                      {partCount > 1
                        ? `${partCount} parts${item.rows.some((x) => x.partName) ? `: ${[...new Set(item.rows.map((x) => x.partName).filter(Boolean))].join(", ")}` : ""}`
                        : `${r.partName ? `${r.partName}, ` : ""}${formatMs(r.startMs)} – ${formatMs(r.endMs)}`}
                    </span>
                    {starred > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-600">
                        <Star className="size-3.5 fill-current" aria-hidden /> {starred}
                      </span>
                    )}
                    <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
                      {working > 0 && <Spinner className="size-3.5" aria-hidden />}
                      {working > 0 ? `${ready} of ${item.rows.length} ready` : `${ready} ready`}
                    </span>
                  </Link>
                </li>
              );
            }
            const r = item.row;
            return (
              <li key={r.id} className="border-t first:border-t-0">
                <Link href={`/videos/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm hover:bg-secondary/50">
                  <span className="tabular-nums">
                    {formatMs(r.startMs)} – {formatMs(r.endMs)}
                  </span>
                  <span className="text-muted-foreground">{r.styleName ?? "deleted style"}</span>
                  <span className="ml-auto text-muted-foreground">
                    {STATUS[r.status] ?? r.status}
                    {r.status === "running" ? ` ${Math.round(r.progress * 100)}%` : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
