"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { FilterBar, FilterChip, FilterGroup, NoMatches } from "@/components/ui/filters";
import { SearchField } from "@/components/ui/search-field";
import { useUrlFilters } from "@/lib/use-url-filters";
import { AnalysisProgress, StatusBadge, isBusy, type AnalysisStatus } from "./status-badge";
import { formatMs } from "@/lib/utils";

type SongRow = {
  id: string;
  title: string;
  durationMs: number | null;
  analysisStatus: AnalysisStatus;
  analysisProgress: number;
  analysisStage: string | null;
  createdAt: string;
};

export function SongList() {
  const [songs, setSongs] = useState<SongRow[] | null>(null);
  // ?q=…&archived=1: the filters stay in the address.
  const [filters, setFilters] = useUrlFilters(["q", "archived"] as const);
  const q = filters.q ?? "";
  const archived = filters.archived === "1";
  const clear = () => setFilters({ q: null, archived: null });
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const load = useCallback(
    async (query: string) => {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (archived) params.set("archived", "1");
      const res = await fetch(`/api/songs${params.size ? `?${params}` : ""}`);
      if (res.ok) setSongs(await res.json());
    },
    [archived],
  );

  useEffect(() => {
    const t = setTimeout(() => load(q), 200);
    return () => clearTimeout(t);
  }, [q, load]);

  // While a song is being transcribed or analysed, refresh every 2 s so its progress moves.
  const anyBusy = songs?.some((s) => isBusy(s.analysisStatus)) ?? false;
  useEffect(() => {
    if (!anyBusy) return;
    const t = setInterval(() => load(q), 2000);
    return () => clearInterval(t);
  }, [anyBusy, q, load]);

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    const body = new FormData();
    body.append("file", file);
    const res = await fetch("/api/songs", { method: "POST", body });
    setUploading(false);
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? "Upload failed.");
      return;
    }
    const song = await res.json();
    router.push(`/songs/${song.id}`);
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Songs</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => fileRef.current?.click()} disabled={uploading}>
            <Plus aria-hidden /> {uploading ? "Uploading…" : "New song"}
          </Button>
        </div>
      </div>
      <FilterBar active={!!q || archived} onClear={clear}>
        <SearchField value={q} onChange={(v) => setFilters({ q: v || null })} label="Search songs" />
        <FilterGroup label="Which songs">
          <FilterChip active={!archived} onClick={() => setFilters({ archived: null })} label="Active" />
          <FilterChip active={archived} onClick={() => setFilters({ archived: "1" })} label="Archived" />
        </FilterGroup>
      </FilterBar>
      <Input
        ref={fileRef}
        id="song-file"
        type="file"
        accept=".mp3,.wav,.flac,.m4a,audio/*"
        className="hidden"
        disabled={uploading}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
        }}
      />
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      {songs && songs.length === 0 && !q && !archived && (
        <p className="text-sm text-muted-foreground">Upload a song to start: it gets transcribed and analysed, then you can cut parts of it into videos.</p>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">
        {!songs && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36 rounded-xl" />)}
        {songs?.map((s, i) => (
          <Link
            key={s.id}
            href={`/songs/${s.id}`}
            style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
            className="flex min-h-36 animate-rise-in flex-col gap-2.5 rounded-xl border bg-card p-4 transition-[border-color,box-shadow,translate] hover:-translate-y-0.5 hover:border-foreground hover:shadow-md"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-semibold">{s.title}</span>
              <span className="text-sm text-muted-foreground">{s.durationMs ? formatMs(s.durationMs).split(".")[0] : ""}</span>
            </span>
            <span>
              <StatusBadge status={s.analysisStatus} />
            </span>
            {isBusy(s.analysisStatus) && <AnalysisProgress stage={s.analysisStage} progress={s.analysisProgress} className="mt-auto" />}
          </Link>
        ))}
        {!archived && (
          <label
            htmlFor="song-file"
            className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-muted-foreground/50 bg-card p-4 text-center transition-colors hover:border-foreground"
          >
            <Upload className="size-5" aria-hidden />
            <span className="text-sm font-semibold">{uploading ? "Uploading…" : "Upload song"}</span>
            <span className="text-xs text-muted-foreground">MP3, WAV, FLAC or M4A</span>
          </label>
        )}
      </div>
      {songs && songs.length === 0 && q && <NoMatches what="songs" onClear={clear} />}
      {songs && songs.length === 0 && !q && archived && (
        <p className="text-sm text-muted-foreground">No archived songs. Archive a song from its page (⋯ menu) to hide it here.</p>
      )}
    </section>
  );
}
