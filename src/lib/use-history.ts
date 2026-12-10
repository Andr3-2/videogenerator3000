"use client";

import { useRef, useState } from "react";
import { emptyHistory, record, redoStep, undoStep, type History } from "@/lib/undo-history";

/**
 * Undo/redo for a draft held elsewhere: call `record(before)` just before each change. Changes that come in a stream
 * (typing a name, dragging an edge) pass the same `mergeKey` and count as one step.
 */
export function useHistory<T>() {
  const [h, setH] = useState<History<T>>(emptyHistory);
  const lastKey = useRef<string | null>(null);
  return {
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
    record(before: T, mergeKey?: string) {
      if (mergeKey && mergeKey === lastKey.current) return;
      lastKey.current = mergeKey ?? null;
      setH((x) => record(x, before));
    },
    undo(current: T, apply: (v: T) => void) {
      const s = undoStep(h, current);
      if (!s) return;
      lastKey.current = null;
      setH(s.history);
      apply(s.value);
    },
    redo(current: T, apply: (v: T) => void) {
      const s = redoStep(h, current);
      if (!s) return;
      lastKey.current = null;
      setH(s.history);
      apply(s.value);
    },
    /** Forget everything (after saving). */
    clear() {
      lastKey.current = null;
      setH(emptyHistory());
    },
  };
}
