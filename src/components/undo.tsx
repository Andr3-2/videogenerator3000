"use client";

import { Redo2, Undo2 } from "lucide-react";
import { useEffect } from "react";
import { isTypingTarget } from "@/components/shell/events";
import { Button } from "@/components/ui/button";
import { undoKey } from "@/lib/undo-history";
import { useStable } from "@/lib/use-stable";

/**
 * Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z or Ctrl+Y redoes, for the editor in `root` while it's on screen (Next keeps left
 * pages mounted, hidden) and not while typing in a box (the box undoes its own text).
 */
export function useUndoKeys(root: React.RefObject<HTMLElement | null>, onUndo: () => void, onRedo: () => void, enabled = true) {
  const handle = useStable((e: KeyboardEvent) => {
    const which = undoKey(e);
    if (!which || !enabled || isTypingTarget(e.target)) return;
    const el = root.current;
    if (!el || !(el.checkVisibility?.() ?? el.offsetParent !== null)) return;
    e.preventDefault();
    if (which === "undo") onUndo();
    else onRedo();
  });
  useEffect(() => {
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [handle]);
}

/** The Undo and Redo buttons, the same on every editor. */
export function UndoButtons({ canUndo, canRedo, onUndo, onRedo, disabled }: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; disabled?: boolean }) {
  return (
    <span className="inline-flex">
      <Button size="icon" variant="ghost" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={disabled || !canUndo} onClick={onUndo}>
        <Undo2 aria-hidden />
      </Button>
      <Button size="icon" variant="ghost" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={disabled || !canRedo} onClick={onRedo}>
        <Redo2 aria-hidden />
      </Button>
    </span>
  );
}
