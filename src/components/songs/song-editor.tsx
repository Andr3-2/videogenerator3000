"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, AudioLines, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseLyrics, toggleEmphasis } from "@/lib/lyrics";
import { cn, formatMs } from "@/lib/utils";
import { StatusBadge, type AnalysisStatus } from "./status-badge";

type Word = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; isEmphasis: boolean };
type Song = {
  id: string;
  title: string;
  language: string;
  durationMs: number | null;
  lyricsText: string | null;
  lyricsSource: "pasted" | "transcribed" | null;
  analysisStatus: AnalysisStatus;
  analysisError: string | null;
  words: Word[];
  beats: { bpm: number | null; beatCount: number; downbeatCount: number } | null;
};

const LANGUAGES = [
  ["en", "English"],
  ["pt", "Portuguese"],
  ["es", "Spanish"],
  ["fr", "French"],
  ["de", "German"],
  ["it", "Italian"],
] as const;

const BUSY: AnalysisStatus[] = ["transcribing", "analysing"];

export function SongEditor({ id }: { id: string }) {
  const [song, setSong] = useState<Song | null>(null);
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/songs/${id}`);
    if (!res.ok) return;
    const data: Song = await res.json();
    setSong(data);
    setText((current) => (dirty ? current : data.lyricsText ?? ""));
  }, [id, dirty]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // Poll while the analyzer works on this song.
  useEffect(() => {
    if (!song || !BUSY.includes(song.analysisStatus)) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [song, load]);

  const busy = song ? BUSY.includes(song.analysisStatus) : false;
  const words = useMemo(() => parseLyrics(text), [text]);
  const lines = useMemo(() => {
    const out: { lineIndex: number; words: typeof words }[] = [];
    for (const w of words) {
      if (!out[w.lineIndex]) out[w.lineIndex] = { lineIndex: w.lineIndex, words: [] };
      out[w.lineIndex].words.push(w);
    }
    return out;
  }, [words]);
  const timing = useMemo(() => {
    const map = new Map<string, Word>();
    song?.words.forEach((w) => map.set(`${w.lineIndex}-${w.wordIndex}`, w));
    return map;
  }, [song]);

  async function patch(body: Record<string, unknown>) {
    setSaving(true);
    const res = await fetch(`/api/songs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setSaving(false);
    if (!res.ok) {
      setMessage((await res.json().catch(() => null))?.error ?? "Could not save.");
      return false;
    }
    setDirty(false);
    await load();
    return true;
  }

  async function run(kind: "transcribe" | "analyze") {
    setMessage(null);
    if (dirty && !(await patch({ lyricsText: text }))) return;
    const res = await fetch(`/api/songs/${id}/${kind}`, { method: "POST" });
    if (!res.ok) setMessage((await res.json().catch(() => null))?.error ?? "Could not start.");
    await load();
  }

  function onToggle(lineIndex: number, wordIndex: number) {
    const next = toggleEmphasis(text, lineIndex, wordIndex);
    setText(next);
    patch({ lyricsText: next });
  }

  if (!song) return <p className="text-sm text-muted-foreground">Loading song…</p>;

  const emphasisCount = words.filter((w) => w.isEmphasis).length;
  const hasLyrics = words.length > 0;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All songs
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">{song.title}</h1>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <StatusBadge status={song.analysisStatus} />
            {song.durationMs ? <span>{formatMs(song.durationMs)}</span> : null}
            {song.beats?.bpm ? <span>· {Math.round(song.beats.bpm)} BPM</span> : null}
          </div>
        </div>
      </div>

      <audio controls preload="metadata" src={`/api/songs/${id}/audio`} className="w-full" />

      {song.analysisStatus === "failed" && song.analysisError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">Analysis failed: {song.analysisError}</p>
      )}
      {message && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{message}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Lyrics</CardTitle>
          <CardDescription>
            Paste the lyrics, one caption line per line. No lyrics? Auto-transcribe fills this box so you can correct it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="lyrics" className="sr-only">
            Lyrics
          </Label>
          <Textarea
            id="lyrics"
            value={text}
            disabled={busy}
            rows={10}
            onChange={(e) => {
              setText(e.target.value);
              setDirty(true);
            }}
          />
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span id="lang-label">Sung in</span>
            <div role="group" aria-labelledby="lang-label" className="inline-flex rounded-md border bg-card p-0.5">
              {LANGUAGES.map(([code, name]) => (
                <button
                  key={code}
                  type="button"
                  title={name}
                  aria-label={name}
                  aria-pressed={song.language === code}
                  disabled={busy}
                  onClick={() => song.language !== code && patch({ language: code })}
                  className={cn(
                    "h-8 min-w-10 rounded px-2 text-xs font-semibold uppercase tracking-wide transition-colors disabled:opacity-50",
                    song.language === code ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!dirty || busy || saving} onClick={() => patch({ lyricsText: text })}>
              {saving ? "Saving…" : "Save lyrics"}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => run("transcribe")}>
              <Wand2 aria-hidden /> {hasLyrics ? "Transcribe again" : "Auto-transcribe"}
            </Button>
            <Button disabled={busy || !hasLyrics} onClick={() => run("analyze")}>
              <AudioLines aria-hidden /> {song.analysisStatus === "ready" ? "Analyse again" : "Analyse song"}
            </Button>
          </div>
          {busy && (
            <p className="text-sm text-muted-foreground">
              {song.analysisStatus === "transcribing"
                ? "Transcribing on the GPU worker. The lyrics appear here when it's done."
                : "Isolating vocals, timing each word and finding the beats. This can take a few minutes."}
            </p>
          )}
        </CardContent>
      </Card>

      {hasLyrics && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Emphasis words</CardTitle>
              <span className="rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-semibold text-yellow-900">
                {emphasisCount} emphasis {emphasisCount === 1 ? "word" : "words"}
              </span>
            </div>
            <CardDescription>Click a word to make it bigger and give it its own colour in the captions.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col">
            {lines.map((line) => {
              const first = timing.get(`${line.lineIndex}-0`);
              return (
                <div key={line.lineIndex} className="flex items-baseline gap-4 border-t py-1.5 first:border-t-0">
                  <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">
                    {first ? formatMs(first.startMs) : ""}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {line.words.map((w) => (
                      <button
                        key={w.wordIndex}
                        type="button"
                        aria-pressed={w.isEmphasis}
                        disabled={busy}
                        onClick={() => onToggle(w.lineIndex, w.wordIndex)}
                        className={cn(
                          "rounded-md border px-1.5 py-1",
                          w.isEmphasis
                            ? "border-yellow-600 bg-yellow-300 text-[17px] font-bold"
                            : "border-transparent hover:bg-secondary",
                        )}
                      >
                        {w.text}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {song.analysisStatus === "ready" && (
        <p className="text-sm text-muted-foreground">
          Ready: {song.words.length} words timed, {song.beats?.beatCount ?? 0} beats found. Cutting the part comes in the next build
          step.
        </p>
      )}
    </div>
  );
}
