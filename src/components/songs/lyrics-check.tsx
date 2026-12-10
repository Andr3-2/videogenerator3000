"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, formatMs } from "@/lib/utils";

type Word = { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number; isEmphasis: boolean };

const HOLD_MS = 150; // keep a word lit a moment after it ends, so short words don't flicker

/**
 * Karaoke view of the analysed lyrics: while the song plays, the word being sung lights up,
 * so you can check the timing the analyzer found. Clicking a word jumps the audio there.
 */
export function LyricsCheck({ words, audio, onSeek }: { words: Word[]; audio: React.RefObject<HTMLAudioElement | null>; onSeek: (ms: number) => void }) {
  const [nowMs, setNowMs] = useState(-1);
  const scroller = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => {
    const map = new Map<number, Word[]>();
    for (const w of words) map.set(w.lineIndex, [...(map.get(w.lineIndex) ?? []), w]);
    return [...map.entries()].sort(([a], [b]) => a - b).map(([lineIndex, ws]) => ({ lineIndex, words: ws.sort((a, b) => a.wordIndex - b.wordIndex) }));
  }, [words]);

  // Follow the audio every frame while it plays (timeupdate alone only fires ~4 times a second), but redraw only when
  // what's shown changes: the lit word, the current line, or how many of its words have started. Setting the time on
  // every frame redrew every line of the song 60 times a second.
  const shownKey = useRef("");
  const latest = useRef(words);
  useEffect(() => {
    latest.current = words;
  });
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    let frame = 0;
    const show = (ms: number) => {
      const ws = latest.current;
      let lit = -1;
      let started = 0;
      let lineStart = -1;
      for (let i = 0; i < ws.length; i++) {
        if (ms >= ws[i].startMs && ms < ws[i].endMs + HOLD_MS) lit = i;
        if (ws[i].startMs <= ms) {
          started++;
          if (ws[i].wordIndex === 0) lineStart = Math.max(lineStart, ws[i].lineIndex);
        }
      }
      const key = `${lit}|${lineStart}|${started}`;
      if (key === shownKey.current) return;
      shownKey.current = key;
      setNowMs(ms);
    };
    const tick = () => {
      show(el.currentTime * 1000);
      if (!el.paused) frame = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const once = () => show(el.currentTime * 1000);
    el.addEventListener("play", start);
    el.addEventListener("seeked", once);
    el.addEventListener("pause", once);
    if (!el.paused) start();
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("play", start);
      el.removeEventListener("seeked", once);
      el.removeEventListener("pause", once);
    };
  }, [audio]);

  const activeKey = useMemo(() => {
    const w = words.find((x) => nowMs >= x.startMs && nowMs < x.endMs + HOLD_MS);
    return w ? `${w.lineIndex}-${w.wordIndex}` : null;
  }, [words, nowMs]);
  const activeLine = useMemo(() => {
    let line = -1;
    for (const l of lines) if (l.words[0] && l.words[0].startMs <= nowMs) line = l.lineIndex;
    return line;
  }, [lines, nowMs]);

  // Keep the current line in view inside the card.
  useEffect(() => {
    if (activeLine < 0) return;
    const box = scroller.current;
    const row = box?.querySelector<HTMLElement>(`[data-line="${activeLine}"]`);
    if (!box || !row) return;
    // The row's position inside the scrolling box. (row.offsetTop is already measured from the box, which is
    // position: relative, so subtracting the box's own offsetTop made every line look "above" the view and
    // sent the list back to the top.)
    const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTo({ top: Math.max(top - box.clientHeight / 3, 0), behavior: "smooth" });
    }
  }, [activeLine]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Check the timing</CardTitle>
        <CardDescription>Play the song: the word being sung lights up. Click any word to jump there.</CardDescription>
      </CardHeader>
      <CardContent>
        <div ref={scroller} className="relative max-h-[420px] overflow-y-auto pr-2">
          {lines.map((line) => (
            <div
              key={line.lineIndex}
              data-line={line.lineIndex}
              className={cn("flex items-baseline gap-4 rounded-md px-2 py-1.5 transition-colors", line.lineIndex === activeLine && "bg-secondary")}
            >
              <span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground">
                {line.words[0] ? formatMs(line.words[0].startMs).split(".")[0] : ""}
              </span>
              <div className="flex flex-wrap gap-x-1 gap-y-0.5">
                {line.words.map((w) => {
                  const key = `${w.lineIndex}-${w.wordIndex}`;
                  const active = key === activeKey;
                  const past = line.lineIndex === activeLine && w.startMs <= nowMs && !active;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onSeek(Math.max(w.startMs - 300, 0))}
                      title={`${formatMs(w.startMs)} – ${formatMs(w.endMs)}`}
                      className={cn(
                        "rounded px-1 text-[17px] leading-relaxed transition-colors",
                        w.isEmphasis && "font-bold text-yellow-700",
                        active ? "bg-primary text-primary-foreground" : past ? "text-foreground" : line.lineIndex === activeLine ? "text-muted-foreground" : "",
                      )}
                    >
                      {w.text}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
