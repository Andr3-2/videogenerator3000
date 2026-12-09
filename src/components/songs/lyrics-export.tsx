"use client";

import { ChevronDown, FileDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { LYRICS_EXPORT_FORMATS, type LyricsExportFormat, lyricsExport } from "@/lib/lyrics-file";

type Song = { title: string; words: { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number }[]; lyricsText: string | null };

/**
 * "Export lyrics" on the song page: a menu of formats (src/lib/lyrics-file.ts). Timed formats use the saved timing,
 * one cue per caption line; they're greyed out until the song is analysed.
 */
export function LyricsExport({ song }: { song: Song }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const timed = song.words.length > 0;

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function download(format: LyricsExportFormat) {
    setOpen(false);
    const file = lyricsExport(format, song);
    if (!file) return toast({ title: "No lyrics to export yet", variant: "info" });
    const url = URL.createObjectURL(new Blob([file.body], { type: `${file.type};charset=utf-8` }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: `Exported ${file.name}` });
  }

  return (
    <div ref={menu} className="relative">
      <Button variant="outline" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!timed && !song.lyricsText?.trim()}>
        <FileDown aria-hidden /> Export lyrics <ChevronDown className="opacity-60" aria-hidden />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-60 overflow-hidden rounded-md border bg-card py-1 shadow-md">
          {LYRICS_EXPORT_FORMATS.map(({ format, label, timed: needsTiming }) => (
            <button
              key={format}
              role="menuitem"
              type="button"
              disabled={needsTiming && !timed}
              title={needsTiming && !timed ? "Analyse the song first: these files carry the timing" : undefined}
              onClick={() => download(format)}
              className="flex w-full px-3 py-2 text-left text-sm hover:bg-secondary disabled:pointer-events-none disabled:opacity-50"
            >
              {label}
            </button>
          ))}
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">{timed ? "Uses the saved timing, one line per caption line." : "Timed files need the song analysed."}</p>
        </div>
      )}
    </div>
  );
}
