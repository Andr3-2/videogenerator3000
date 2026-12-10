"use client";

import { Merge, Pause, Play, RotateCcw, Scissors } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { SECTION_COLOR, SectionBar } from "@/components/section-bar";
import { refreshStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { UndoButtons, useUndoKeys } from "@/components/undo";
import { UnsavedBar, useLeaveGuard } from "@/components/unsaved";
import { useHistory } from "@/lib/use-history";
import { mergeWithNext, moveEdge, renameSection, sectionAt, sectionKind, sectionsProblem, splitAt, type SongSection } from "@/lib/song-sections";
import { useMediaFrames } from "@/lib/use-media-frames";
import { cn, formatMs } from "@/lib/utils";

/** Play the song from `ms`. */
function playFrom(audio: HTMLMediaElement | null, ms: number) {
  if (!audio) return;
  audio.currentTime = ms / 1000;
  if (audio.paused) audio.play().catch(() => undefined);
}

/**
 * The song's sections under its player, with a playhead: click one to play it. The section being played is
 * outlined.
 */
export function SongSectionsBar({ sections, durationMs, audio }: { sections: SongSection[]; durationMs: number; audio: React.RefObject<HTMLAudioElement | null> }) {
  const line = useRef<HTMLSpanElement>(null);
  const [current, setCurrent] = useState(-1);
  useMediaFrames(audio, (ms) => {
    if (line.current) line.current.style.left = `${(ms / durationMs) * 100}%`;
    const i = sectionAt(sections, ms);
    if (i !== current) setCurrent(i);
  });
  return (
    <div className="relative">
      <SectionBar sections={sections} durationMs={durationMs} current={current} onSection={(i) => playFrom(audio.current, sections[i].startMs)} />
      <span ref={line} aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground" style={{ left: 0 }} />
    </div>
  );
}

/**
 * Correct the sections: rename them, drag the edges between them on the bar, split one at the playhead, join one
 * with the next, or go back to the ones found from the lyrics and beats. Saved for the whole app (every timeline of
 * the song shows them).
 */
export function SectionsEditor({
  songId,
  sections: saved,
  edited,
  durationMs,
  audio,
  onSaved,
}: {
  songId: string;
  sections: SongSection[];
  edited: boolean;
  durationMs: number;
  audio: React.RefObject<HTMLAudioElement | null>;
  onSaved: () => void;
}) {
  const [draft, setDraftNow] = useState<SongSection[] | null>(null);
  const history = useHistory<SongSection[] | null>();
  const root = useRef<HTMLDivElement>(null);
  /** A change, remembered for Undo; typing one name or dragging one edge counts as one step. */
  const setDraft = (next: SongSection[], mergeKey?: string) => {
    history.record(draft, mergeKey);
    setDraftNow(next);
  };
  const undo = () => history.undo(draft, setDraftNow);
  const redo = () => history.redo(draft, setDraftNow);
  useUndoKeys(root, undo, redo);
  const discard = useCallback(() => setDraftNow(null), []);
  useLeaveGuard(draft !== null, "the song's sections", discard);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sections = draft ?? saved;
  // The section the song is playing in (-1 while paused): its button becomes Pause.
  const [playingAt, setPlayingAt] = useState(-1);
  useMediaFrames(audio, (ms, playing) => {
    const i = playing ? sectionAt(sections, ms) : -1;
    if (i !== playingAt) setPlayingAt(i);
  });
  const problem = draft ? sectionsProblem(draft, durationMs) : null;
  const nowMs = () => (audio.current?.currentTime ?? 0) * 1000;

  async function send(method: "PUT" | "DELETE") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/songs/${songId}/sections`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "PUT" ? JSON.stringify({ sections: draft }) : undefined,
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't save the sections.");
    setDraftNow(null);
    history.clear();
    toast({ title: method === "PUT" ? "Sections saved" : "Back to the detected sections" });
    refreshStatus();
    onSaved();
  }

  return (
    <div ref={root}>
    <Card>
      <CardHeader>
        <CardTitle>Sections</CardTitle>
        <CardDescription>
          {edited
            ? "Corrected by you. They show on every timeline of this song, and Generate clips picks parts from them."
            : "Found from the lyrics (stanzas and repeated lines) and the beats. Correct them here: they show on every timeline of this song."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SectionBar
          sections={sections}
          durationMs={durationMs}
          onSection={(i) => playFrom(audio.current, sections[i].startMs)}
          onEdge={(i, ms) => setDraft(moveEdge(sections, i, ms), `edge:${i}`)}
          className="h-9"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setDraft(splitAt(sections, nowMs()))} title="Split the section being played where the song is now">
            <Scissors aria-hidden /> Split at playhead
          </Button>
          {edited && !draft && (
            <Button variant="ghost" onClick={() => send("DELETE")} disabled={busy}>
              <RotateCcw aria-hidden /> Use the detected sections
            </Button>
          )}
          <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            Drag the edges between sections on the bar to move them.
            <UndoButtons canUndo={history.canUndo} canRedo={history.canRedo} onUndo={undo} onRedo={redo} disabled={busy} />
          </span>
        </div>
        <ol className="flex flex-col divide-y rounded-md border">
          {sections.map((s, i) => (
            <li key={`${i}-${s.startMs}`} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
              <span aria-hidden className={cn("size-3 shrink-0 rounded-sm border", SECTION_COLOR[sectionKind(s.label)])} />
              <Input
                aria-label={`Name of section ${i + 1}`}
                value={s.label}
                maxLength={40}
                onChange={(e) => setDraft(renameSection(sections, i, e.target.value), `name:${i}`)}
                className="w-48"
              />
              <span className="text-sm tabular-nums text-muted-foreground">
                {formatMs(s.startMs)} – {formatMs(s.endMs)}
              </span>
              <span className="ml-auto flex gap-1">
                {playingAt === i ? (
                  <Button size="icon" variant="ghost" aria-label={`Pause ${s.label}`} title="Pause" onClick={() => audio.current?.pause()}>
                    <Pause aria-hidden />
                  </Button>
                ) : (
                  <Button size="icon" variant="ghost" aria-label={`Play ${s.label}`} title="Play" onClick={() => playFrom(audio.current, s.startMs)}>
                    <Play aria-hidden />
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Join ${s.label} with the next section`}
                  title="Join with the next section"
                  disabled={i === sections.length - 1}
                  onClick={() => setDraft(mergeWithNext(sections, i))}
                >
                  <Merge aria-hidden />
                </Button>
              </span>
            </li>
          ))}
        </ol>
        {(error || problem) && <p className="text-sm text-red-700">{error ?? problem}</p>}
        {draft && (
          <UnsavedBar onDiscard={() => {
              history.record(draft);
              setDraftNow(null);
            }} onSave={() => send("PUT")} saving={busy} canSave={!problem} saveLabel="Save sections">
            Sections changed: not saved yet. Every timeline of the song keeps the saved ones until you save.
          </UnsavedBar>
        )}
      </CardContent>
    </Card>
    </div>
  );
}
