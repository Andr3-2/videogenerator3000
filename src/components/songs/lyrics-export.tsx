"use client";

import { FileDown } from "lucide-react";
import { ActionMenu } from "@/components/ui/menu";
import { toast } from "@/components/ui/toast";
import { LYRICS_EXPORT_FORMATS, type LyricsExportFormat, lyricsExport } from "@/lib/lyrics-file";

type Song = { title: string; words: { lineIndex: number; wordIndex: number; text: string; startMs: number; endMs: number }[]; lyricsText: string | null };

/**
 * "Export lyrics" on the song page: a menu of formats (src/lib/lyrics-file.ts). Timed formats use the saved timing,
 * one cue per caption line; they're greyed out until the song is analysed.
 */
export function LyricsExport({ song }: { song: Song }) {
  const timed = song.words.length > 0;

  function download(format: LyricsExportFormat) {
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
    <ActionMenu
      label="Export lyrics"
      disabled={!timed && !song.lyricsText?.trim()}
      note={timed ? "Uses the saved timing, one line per caption line." : "Timed files need the song analysed."}
      items={LYRICS_EXPORT_FORMATS.map(({ format, label, timed: needsTiming }) => ({
        label,
        disabled: needsTiming && !timed,
        title: needsTiming && !timed ? "Analyse the song first: these files carry the timing" : undefined,
        onSelect: () => download(format),
      }))}
    >
      <FileDown aria-hidden /> Export lyrics
    </ActionMenu>
  );
}
