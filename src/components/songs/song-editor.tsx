"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, AudioLines, FileUp, ListChecks, Pencil, Wand2 } from "lucide-react";
import { EditableTitle } from "@/components/editable-title";
import { Segmented } from "@/components/captions/controls";
import { LyricsCheck } from "@/components/songs/lyrics-check";
import { SectionsEditor, SongSectionsBar } from "@/components/songs/sections-editor";
import type { SongSection } from "@/lib/song-sections";
import { LyricsExport } from "@/components/songs/lyrics-export";
import { TimingEditor } from "@/components/songs/timing-editor";
import { SongActions } from "@/components/songs/song-actions";
import { SongVideos } from "@/components/songs/song-videos";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { type LineTime, LYRICS_FILE_MAX_BYTES, LYRICS_FILE_TYPES, lyricsFromFile, shiftTimes, timedLyricsFromFile } from "@/lib/lyrics-file";
import { parseLyrics, toggleEmphasis } from "@/lib/lyrics";
import { MediaControls } from "@/components/media-controls";
import { useMediaShortcuts } from "@/components/player-surface";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import { cn, formatMs } from "@/lib/utils";
import { AnalysisProgress, StatusBadge, type AnalysisStatus } from "./status-badge";
import { StopAnalysis } from "./stop-analysis";

type Word = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; isEmphasis: boolean; guessed: boolean };
type Song = {
  id: string;
  title: string;
  language: string;
  durationMs: number | null;
  lyricsText: string | null;
  lyricsSource: "pasted" | "transcribed" | null;
  analysisStatus: AnalysisStatus;
  analysisError: string | null;
  analysisProgress: number;
  analysisStage: string | null;
  archivedAt: string | null;
  realign: { lineIndex: number; status: "queued" | "running" | "done" | "failed"; error?: string } | null;
  words: Word[];
  beats: { bpm: number | null; beatCount: number; downbeatCount: number } | null;
  sections: SongSection[];
  sectionsEdited: boolean;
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
  const [editing, setEditing] = useState(false); // a ready song shows the timing check unless this is on
  const [view, setView] = useState<"follow" | "timing" | "sections">("follow");
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // An imported file waiting for "Replace" (the box already had lyrics).
  const [imported, setImported] = useState<{ name: string; lines: string[]; times?: LineTime[] } | null>(null);
  // An imported subtitle or LRC file's line times, offered for Analyse instead of listening for the words (the
  // analyzer can get the timing wrong); `shiftSeconds` moves them, for a file timed to a video.
  const [fileTiming, setFileTiming] = useState<{ name: string; times: LineTime[] } | null>(null);
  const [useFileTiming, setUseFileTiming] = useState(true);
  const [shiftSeconds, setShiftSeconds] = useState("0");
  // The file the box's unsaved lyrics came from (for the notice), and "leave the lyrics without saving?".
  const [importedFrom, setImportedFrom] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const lastStatus = useRef<AnalysisStatus | null>(null);
  usePauseWhenHidden(audioRef);
  useMediaShortcuts(audioRef); // Space plays/pauses, ← / → jump 5 s

  const load = useCallback(async () => {
    const res = await fetch(`/api/songs/${id}`);
    if (!res.ok) return;
    const data: Song = await res.json();
    if (data.analysisStatus === "ready" && lastStatus.current && lastStatus.current !== "ready") setEditing(false);
    lastStatus.current = data.analysisStatus;
    setSong(data);
    setText((current) => (dirty ? current : (data.lyricsText ?? "")));
  }, [id, dirty]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // Closing or reloading the tab with unsaved lyrics: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Poll while the analyzer works on this song (a whole analysis, or re-aligning one line).
  useEffect(() => {
    const realigning = song?.realign && (song.realign.status === "queued" || song.realign.status === "running");
    if (!song || (!BUSY.includes(song.analysisStatus) && !realigning)) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [song, load]);

  const busy = song ? BUSY.includes(song.analysisStatus) : false;
  const words = useMemo(() => parseLyrics(text), [text]);
  // The file's times fit while the box has as many lines as the file had (emphasis marks or fixed typos are fine).
  const fileTimingFits = !!fileTiming && fileTiming.times.length === new Set(words.map((w) => w.lineIndex)).size;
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

  async function saveTitle(title: string) {
    if (!song) return;
    setSong({ ...song, title }); // show it straight away
    const res = await fetch(`/api/songs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) setMessage((await res.json().catch(() => null))?.error ?? "Could not rename the song.");
    await load();
  }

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
    setImportedFrom(null);
    await load();
    return true;
  }

  async function run(kind: "transcribe" | "analyze") {
    setMessage(null);
    if (dirty && !(await patch({ lyricsText: text }))) return;
    // Analyse with the imported file's line times (shifted as asked) instead of listening for each word.
    const timed = kind === "analyze" && fileTiming && useFileTiming && fileTimingFits;
    const res = await fetch(`/api/songs/${id}/${kind}`, {
      method: "POST",
      ...(timed
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lineTimes: shiftTimes(fileTiming.times, Math.round((Number(shiftSeconds) || 0) * 1000)) }) }
        : {}),
    });
    if (!res.ok) setMessage((await res.json().catch(() => null))?.error ?? "Could not start.");
    else if (kind === "analyze") setFileTiming(null);
    await load();
  }

  /** Lyrics from a subtitle, LRC or text file: into the box, to check and save (asks first if the box has lyrics). */
  async function importFile(file: File) {
    setMessage(null);
    if (file.size > LYRICS_FILE_MAX_BYTES) return setMessage(`${file.name} is too big for a lyrics file.`);
    const raw = await file.text();
    const timed = timedLyricsFromFile(raw);
    const lines = timed?.lines ?? lyricsFromFile(raw);
    if (!lines.length) return setMessage(`No lyrics found in ${file.name}.`);
    const found = { name: file.name, lines, times: timed?.times };
    if (text.trim()) setImported(found);
    else applyImport(found);
  }
  function applyImport(file: { name: string; lines: string[]; times?: LineTime[] }) {
    setText(file.lines.join("\n"));
    setDirty(true);
    setImportedFrom(file.name);
    setImported(null);
    setFileTiming(file.times ? { name: file.name, times: file.times } : null);
    setUseFileTiming(Boolean(file.times));
    setShiftSeconds("0");
    toast({
      title: `${file.lines.length} line${file.lines.length === 1 ? "" : "s"} imported from ${file.name}`,
      description: file.times ? "With its times. Not saved yet: check them, then Save and analyse." : "Not saved yet: check them, then Save and analyse.",
    });
  }

  function discardLyrics() {
    setText(song?.lyricsText ?? "");
    setDirty(false);
    setImportedFrom(null);
    setFileTiming(null);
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
          <EditableTitle value={song.title} onSave={saveTitle} label="Rename song" />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <StatusBadge status={song.analysisStatus} />
            {song.durationMs ? <span>{formatMs(song.durationMs)}</span> : null}
            {song.beats?.bpm ? <span>· {Math.round(song.beats.bpm)} BPM</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <LyricsExport song={song} />
          {song.analysisStatus === "ready" && (
            <Button variant={editing ? "outline" : "default"} onClick={() => (editing && dirty ? setLeaving(true) : setEditing(!editing))}>
              {editing ? <ListChecks aria-hidden /> : <Pencil aria-hidden />}
              {editing ? "Back to timing check" : "Edit lyrics or re-analyse"}
            </Button>
          )}
          <SongActions songId={id} title={song.title} archived={Boolean(song.archivedAt)} onChanged={load} />
        </div>
      </div>

      {song.archivedAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary px-3 py-2 text-sm">
          <span>Archived: hidden from the Songs list, and it can&apos;t be used for new videos. Its videos are kept.</span>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await fetch(`/api/songs/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: false }) });
              load();
            }}
          >
            Restore
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <audio ref={audioRef} preload="metadata" src={`/api/songs/${id}/audio`} />
        <MediaControls target={audioRef} volume />
        {song.analysisStatus === "ready" && song.durationMs && song.sections.length > 0 && (
          <SongSectionsBar sections={song.sections} durationMs={song.durationMs} audio={audioRef} />
        )}
        {song.analysisStatus === "ready" && (
          <p className="text-sm text-muted-foreground">
            Ready: {song.words.length} words timed, {song.beats?.beatCount ?? 0} beats found.
          </p>
        )}
      </div>

      {song.analysisStatus === "failed" && song.analysisError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">Analysis failed: {song.analysisError}</p>
      )}
      {message && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{message}</p>}

      {song.analysisStatus === "ready" && !editing && song.words.length > 0 && (
        <div className="w-[26rem] max-w-full">
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: "follow", label: "Follow along" },
              {
                value: "timing",
                label: (() => {
                  const n = song.words.filter((w) => w.guessed).length;
                  return n ? `Timing (${n} to check)` : "Timing";
                })(),
              },
              { value: "sections", label: "Sections" },
            ]}
          />
        </div>
      )}

      {song.analysisStatus === "ready" && !editing && view === "sections" && song.durationMs ? (
        <SectionsEditor songId={id} sections={song.sections} edited={song.sectionsEdited} durationMs={song.durationMs} audio={audioRef} onSaved={load} />
      ) : song.analysisStatus === "ready" && !editing && view === "timing" ? (
        <TimingEditor
          // A fresh editor whenever the saved timing changes (after Save or a re-align).
          key={song.words.map((w) => `${w.startMs}-${w.endMs}-${w.guessed ? 1 : 0}`).join(",")}
          songId={id}
          words={song.words}
          lengthMs={song.durationMs ?? Math.max(...song.words.map((w) => w.endMs), 1000) + 2000}
          audio={audioRef}
          realign={song.realign}
          onChanged={load}
        />
      ) : song.analysisStatus === "ready" && !editing ? (
        <LyricsCheck
          words={song.words}
          audio={audioRef}
          onSeek={(ms) => {
            const el = audioRef.current;
            if (!el) return;
            el.currentTime = ms / 1000;
            if (el.paused) el.play().catch(() => undefined);
          }}
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Lyrics</CardTitle>
              <CardDescription>Paste the lyrics, one caption line per line, or import them from a subtitle file (.srt, .vtt, .lrc or .txt). No lyrics? Auto-transcribe fills this box so you can correct it.</CardDescription>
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
              {dirty && !busy && (
                <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
                  <span className="min-w-0 flex-1">
                    <strong>{importedFrom ? `Imported from ${importedFrom}: not saved yet.` : "Lyrics changed: not saved yet."}</strong>{" "}
                    {song.words.length > 0
                      ? "The song and its videos still use the old lyrics until you save them and analyse the song again (it times every word)."
                      : "Save them, then analyse the song to time every word."}
                  </span>
                  <Button size="sm" variant="ghost" onClick={discardLyrics}>
                    Discard
                  </Button>
                  <Button size="sm" disabled={!hasLyrics} onClick={() => run("analyze")}>
                    <AudioLines aria-hidden /> Save and analyse
                  </Button>
                </div>
              )}
              {fileTiming && !busy && (
                <div className="flex flex-col gap-2 rounded-md border bg-secondary/40 px-3 py-2.5 text-sm">
                  {fileTimingFits ? (
                    <>
                      <label className="flex cursor-pointer items-start gap-2">
                        <input type="checkbox" checked={useFileTiming} onChange={(e) => setUseFileTiming(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
                        <span>
                          <strong>Use the times in {fileTiming.name}</strong>
                          <span className="block text-muted-foreground">
                            Analyse times each line from the file instead of listening for the words: use it when the analysis gets the timing wrong. A
                            line&apos;s words share its time; fix any line afterwards in the timing editor. The vocals and beats are still worked out.
                          </span>
                        </span>
                      </label>
                      {useFileTiming && (
                        <label className="ml-6 flex flex-wrap items-center gap-2 text-muted-foreground">
                          Shift the times by
                          <input
                            type="number"
                            step={0.1}
                            value={shiftSeconds}
                            onChange={(e) => setShiftSeconds(e.target.value)}
                            className="h-8 w-20 rounded-md border bg-background px-2 text-foreground tabular-nums"
                            aria-label="Shift the file's times by, in seconds"
                          />
                          s
                          <span className="w-full text-xs">
                            For a file timed to a video: if the song starts 4 s into the video, enter −4. The first line then starts at{" "}
                            {formatMs(shiftTimes(fileTiming.times.slice(0, 1), Math.round((Number(shiftSeconds) || 0) * 1000))[0]?.startMs ?? 0)}.
                          </span>
                        </label>
                      )}
                    </>
                  ) : (
                    <p className="text-muted-foreground">
                      The lines changed since importing {fileTiming.name} ({fileTiming.times.length} timed lines in the file), so its times can&apos;t be used.
                      Import it again to use them.
                    </p>
                  )}
                </div>
              )}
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
                <Button variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
                  <FileUp aria-hidden /> Import from a file
                </Button>
                <input
                  ref={fileInput}
                  type="file"
                  accept={LYRICS_FILE_TYPES}
                  className="hidden"
                  aria-hidden
                  tabIndex={-1}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) importFile(file);
                  }}
                />
                <Button variant="outline" disabled={busy} onClick={() => run("transcribe")}>
                  <Wand2 aria-hidden /> {hasLyrics ? "Transcribe again" : "Auto-transcribe"}
                </Button>
                <Button disabled={busy || !hasLyrics} onClick={() => run("analyze")}>
                  <AudioLines aria-hidden /> {song.analysisStatus === "ready" ? "Analyse again" : "Analyse song"}
                </Button>
              </div>
              {busy && (
                <div className="flex flex-col gap-2 rounded-md border bg-secondary/40 p-3">
                  <AnalysisProgress stage={song.analysisStage} progress={song.analysisProgress} />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {song.analysisStatus === "transcribing"
                        ? "The lyrics appear here when it's done. You can leave this page; it keeps going."
                        : "Separating the vocals, timing each word and finding the beats. You can leave this page; it keeps going."}
                    </p>
                    <StopAnalysis
                      songId={song.id}
                      status={song.analysisStatus === "transcribing" ? "transcribing" : "analysing"}
                      hasWords={song.words.length > 0}
                      onStopped={load}
                    />
                  </div>
                </div>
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
                      <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">{first ? formatMs(first.startMs) : ""}</span>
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
                              w.isEmphasis ? "border-yellow-600 bg-yellow-300 text-[17px] font-bold" : "border-transparent hover:bg-secondary",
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
        </>
      )}

      <SongVideos songId={id} />

      {leaving && (
        <Dialog open onClose={() => setLeaving(false)} title="Your lyrics aren't saved">
          <p className="text-sm text-muted-foreground">
            {importedFrom ? `The lyrics imported from ${importedFrom}` : "The changes in the lyrics box"} aren&apos;t saved. Going back to the timing check shows the
            song&apos;s saved lyrics{song.words.length > 0 ? ", and its videos keep using them until it's analysed again" : ""}.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setLeaving(false)}>
              Keep editing
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                discardLyrics();
                setLeaving(false);
                setEditing(false);
              }}
            >
              Discard changes
            </Button>
            <Button
              onClick={() => {
                setLeaving(false);
                run("analyze");
              }}
            >
              <AudioLines aria-hidden /> Save and analyse
            </Button>
          </div>
        </Dialog>
      )}

      {imported && (
        <Dialog open onClose={() => setImported(null)} title="Replace the lyrics in the box?">
          <p className="text-sm text-muted-foreground">
            {imported.name} has {imported.lines.length} line{imported.lines.length === 1 ? "" : "s"}. They replace what&apos;s in the box now. Nothing is saved
            until you click Save and analyse{song.words.length > 0 ? ": the song keeps its old lyrics and timing until then" : ""}.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setImported(null)}>
              Keep what&apos;s there
            </Button>
            <Button onClick={() => applyImport(imported)}>Replace with the file&apos;s lyrics</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
