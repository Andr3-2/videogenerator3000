"use client";

// The selected part's handles, the same on every timeline (the clip trim editor, Generate clips' waveform, a piece
// in Generate video): a dark bar on each edge, dragged with the pointer or moved with ← / → (Shift: bigger steps)
// once focused. The selected part itself is tinted and outlined in the main colour (\`bg-primary/15 ring-2 ring-primary\`).

/** The handle's look (an absolutely placed element centred on the edge with -translate-x-1/2). */
export const HANDLE_CLASS =
  "absolute top-1/2 z-10 h-10 max-h-[85%] w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none rounded-sm border-2 border-background bg-foreground shadow outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The selected part's tint and outline. */
export const SELECTED_PART_CLASS = "bg-primary/15 ring-2 ring-primary ring-inset";

/** The same look for elements styled from code (WaveSurfer's region, in its own shadow DOM). */
export const HANDLE_STYLE: Partial<CSSStyleDeclaration> = {
  width: "12px",
  top: "15%",
  height: "70%",
  background: "var(--foreground)",
  border: "2px solid var(--background)",
  borderRadius: "3px",
  boxShadow: "0 1px 3px rgb(0 0 0 / 0.3)",
  outline: "none",
};
export const SELECTED_PART_COLOR = "color-mix(in oklab, var(--primary) 15%, transparent)";

/**
 * How far ← / → move a focused handle or part: `small` ms, `big` with Shift; null for other keys. Stops the key there
 * (not the page's ← / → that skip the song).
 */
export function arrowStep(e: { key: string; shiftKey: boolean; preventDefault: () => void; stopPropagation: () => void }, small = 100, big = 1000): number | null {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return null;
  e.preventDefault();
  e.stopPropagation();
  return (e.shiftKey ? big : small) * (e.key === "ArrowLeft" ? -1 : 1);
}
