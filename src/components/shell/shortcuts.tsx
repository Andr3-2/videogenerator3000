"use client";

import { useEffect, useState } from "react";
import { isTypingTarget } from "@/components/shell/events";
import { Dialog } from "@/components/ui/dialog";

// The list of keyboard shortcuts: press ? anywhere (not while typing), or the keyboard button in the sidebar.

const mod = () => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl");

const SECTIONS: { title: string; rows: [string[], string][] }[] = [
  {
    title: "Anywhere",
    rows: [
      [["MOD", "K"], "Search and jump to a song, batch, style or page"],
      [["?"], "Show this list"],
      [["/"], "Jump into the page's search box (Esc clears it)"],
      [["Esc"], "Close a dialog, menu or the search"],
    ],
  },
  {
    title: "Video players (video pages, the results wall, the library)",
    rows: [
      [["Space"], "Play or pause (a click on the video does too)"],
      [["←", "→"], "Previous or next video when there are arrows, otherwise back or forward 5 s"],
      [["Scroll"], "Volume up or down, with the pointer over the player (remembered for every player)"],
    ],
  },
  {
    title: "Timelines (Generate clips, Generate video, song timing, clip trimming)",
    rows: [
      [["MOD", "Scroll"], "Zoom in or out around the pointer (or pinch)"],
      [["Scroll"], "Move along the timeline"],
      [["Drag"], "On the ruler or an empty track: move the playhead (the red line)"],
      [["←", "→"], "On a focused handle or piece: move it 100 ms (with Shift: 1 s)"],
      [["MOD", "Z"], "Undo (Generate video, sections, timing)"],
      [["MOD", "Shift", "Z"], "Redo (or Ctrl + Y)"],
    ],
  },
  {
    title: "Generate steps (picking a song, video or caption style)",
    rows: [
      [["Space"], "Preview the picked one (or the card with the focus) in a player; Space again plays or pauses"],
      [["Enter"], "Pick the card with the focus; Next (top right) moves on"],
    ],
  },
  {
    title: "Song page, Make page and caption designer",
    rows: [
      [["Space"], "Play or pause the song"],
      [["←", "→"], "Back or forward 5 s (not while editing text)"],
    ],
  },
  {
    title: "Titles and fields",
    rows: [
      [["Enter"], "Save a renamed title or a time"],
      [["Esc"], "Cancel renaming"],
    ],
  },
];

export function ShortcutsDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("vg-shortcuts", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("vg-shortcuts", onOpen);
    };
  }, []);

  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Keyboard shortcuts">
      <div className="flex flex-col gap-5">
        {SECTIONS.map((s) => (
          <section key={s.title} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.title}</h3>
            <dl className="flex flex-col gap-1.5">
              {s.rows.map(([keys, what]) => (
                <div key={what} className="flex items-start justify-between gap-4 text-sm">
                  <dt className="flex shrink-0 gap-1">
                    {keys.map((k) => (
                      <kbd key={k} className="min-w-7 rounded border bg-secondary px-1.5 py-0.5 text-center text-xs font-medium">
                        {k === "MOD" ? mod() : k}
                      </kbd>
                    ))}
                  </dt>
                  <dd className="text-right text-muted-foreground">{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
