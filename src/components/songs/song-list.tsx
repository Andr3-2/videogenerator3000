"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { StatusBadge, type AnalysisStatus } from "./status-badge";
import { formatMs } from "@/lib/utils";

type SongRow = {
  id: string;
  title: string;
  durationMs: number | null;
  analysisStatus: AnalysisStatus;
  createdAt: string;
};

export function SongList() {
  const [songs, setSongs] = useState<SongRow[] | null>(null);
  const [q, setQ] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const load = useCallback(async (query: string) => {
    const res = await fetch(`/api/songs${query ? `?q=${encodeURIComponent(query)}` : ""}`);
    if (res.ok) setSongs(await res.json());
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(q), 200);
    return () => clearTimeout(t);
  }, [q, load]);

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
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Song</h2>
        <label className="flex h-10 w-full max-w-80 items-center gap-2 rounded-md border bg-card px-3">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            aria-label="Search songs"
            placeholder="Search songs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">
        {songs?.map((s) => (
          <Link
            key={s.id}
            href={`/songs/${s.id}`}
            className="flex min-h-36 flex-col gap-2.5 rounded-xl border bg-card p-4 hover:border-foreground"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-semibold">{s.title}</span>
              <span className="text-sm text-muted-foreground">{s.durationMs ? formatMs(s.durationMs).split(".")[0] : ""}</span>
            </span>
            <span>
              <StatusBadge status={s.analysisStatus} />
            </span>
          </Link>
        ))}
        <label className="flex min-h-36 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-zinc-400 bg-card p-4 text-center">
          <Upload className="size-5" aria-hidden />
          <span className="text-sm font-semibold">{uploading ? "Uploading…" : "Upload song"}</span>
          <span className="text-xs text-muted-foreground">MP3, WAV, FLAC or M4A</span>
          <Input
            ref={fileRef}
            type="file"
            accept=".mp3,.wav,.flac,.m4a,audio/*"
            className="hidden"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
            }}
          />
        </label>
      </div>
      {songs && songs.length === 0 && q && <p className="text-sm text-muted-foreground">No songs match “{q}”.</p>}
    </section>
  );
}
