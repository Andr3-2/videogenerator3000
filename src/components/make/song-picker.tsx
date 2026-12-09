"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { cn, formatMs } from "@/lib/utils";

export type PickableSong = { id: string; title: string; durationMs: number | null; analysisStatus: string };

/**
 * The first choice of the Generate pages: one of the band's songs. Songs not analysed yet are shown but can't be
 * picked (their lyrics and beats aren't known).
 */
export function SongPicker({ songs, value, onChange }: { songs: PickableSong[]; value: string | null; onChange: (id: string) => void }) {
  if (!songs.length)
    return (
      <p className="text-sm text-muted-foreground">
        No songs yet:{" "}
        <Link href="/" className="underline underline-offset-2">
          upload one under Songs
        </Link>
        .
      </p>
    );
  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card">
      {songs.map((s) => {
        const analysed = s.analysisStatus === "ready";
        const picked = s.id === value;
        return (
          <li key={s.id}>
            <button
              type="button"
              aria-pressed={picked}
              disabled={!analysed}
              onClick={() => onChange(s.id)}
              className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm disabled:opacity-50", picked ? "bg-secondary font-semibold" : "hover:bg-secondary/60")}
            >
              <span className={cn("grid size-5 place-items-center rounded-full border", picked && "border-transparent bg-foreground text-background")}>
                {picked && <Check className="size-3.5" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1 truncate">{s.title}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{analysed ? formatMs(s.durationMs ?? 0).split(".")[0] : "Not analysed yet"}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
