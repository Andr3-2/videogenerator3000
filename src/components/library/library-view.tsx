"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { ClipLibrary } from "./clip-library";
import type { Mood } from "./mood-picker";
import { StockBrowser } from "./stock-browser";

type Tab = "clips" | "stock";

export function LibraryView({ initialTab, initialQuery }: { initialTab: Tab; initialQuery: string }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [moods, setMoods] = useState<Mood[]>([]);
  // Bumped when stock clips are kept, so the clips tab reloads when you switch to it.
  const [version, setVersion] = useState(0);

  const loadMoods = useCallback(async () => {
    const res = await fetch("/api/moods");
    if (res.ok) setMoods(await res.json());
  }, []);

  useEffect(() => {
    const t = setTimeout(loadMoods, 0);
    return () => clearTimeout(t);
  }, [loadMoods]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Library</h1>
        <p className="text-sm text-muted-foreground">Footage for your videos. Every clip is stored vertical at 1080 × 1920, tagged with moods that builds pick from.</p>
      </div>
      <div role="tablist" aria-label="Library" className="flex gap-1 border-b">
        {(
          [
            ["clips", "Your clips"],
            ["stock", "Find stock footage"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            type="button"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              "-mb-px min-h-10 border-b-2 px-3 text-sm font-medium",
              tab === value ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "clips" ? (
          <ClipLibrary key={version} moods={moods} reloadMoods={loadMoods} />
        ) : (
          <StockBrowser
            moods={moods}
            initialQuery={initialQuery}
            onKept={() => {
              setVersion((v) => v + 1);
              loadMoods();
            }}
          />
        )}
      </div>
    </div>
  );
}
