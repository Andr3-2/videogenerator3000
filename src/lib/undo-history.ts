/**
 * Undo and redo for a draft (a timeline, lyric timing, sections): the states before each change, and the ones undone.
 * Pure; useUndo (src/lib/use-undo.ts) keeps one in state and binds Ctrl/⌘+Z, Ctrl/⌘+Shift+Z and Ctrl+Y.
 */
export type History<T> = { past: T[]; future: T[] };

export const UNDO_LIMIT = 100;
export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

/** A change was made from `before`: it can be undone; what was undone can't be redone any more. */
export function record<T>(h: History<T>, before: T, limit = UNDO_LIMIT): History<T> {
  return { past: [...h.past, before].slice(-limit), future: [] };
}

/** Step back from `current`: the state to show and the new history, or null when there's nothing to undo. */
export function undoStep<T>(h: History<T>, current: T): { value: T; history: History<T> } | null {
  if (!h.past.length) return null;
  return { value: h.past[h.past.length - 1], history: { past: h.past.slice(0, -1), future: [current, ...h.future] } };
}

/** Step forward again from `current`, or null when nothing was undone. */
export function redoStep<T>(h: History<T>, current: T): { value: T; history: History<T> } | null {
  if (!h.future.length) return null;
  return { value: h.future[0], history: { past: [...h.past, current], future: h.future.slice(1) } };
}

/** Which of the shortcuts a key press is: undo (Ctrl/⌘+Z), redo (Ctrl/⌘+Shift+Z, Ctrl+Y), or neither. */
export function undoKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): "undo" | "redo" | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === "z") return e.shiftKey ? "redo" : "undo";
  if (k === "y" && !e.shiftKey) return "redo";
  return null;
}
