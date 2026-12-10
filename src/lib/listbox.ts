// Pure parts of the app's dropdown (`components/ui/select.tsx`): which option the keys move to, type-to-find,
// and where the list opens. Kept here so they can be tested without a browser.

/** The option a key moves to from `from` (-1 = none yet), skipping disabled ones; null if the key doesn't move. */
export function moveActive(key: string, from: number, disabled: boolean[]): number | null {
  const n = disabled.length;
  const enabled = (i: number) => i >= 0 && i < n && !disabled[i];
  const scan = (start: number, step: 1 | -1) => {
    for (let i = start; i >= 0 && i < n; i += step) if (enabled(i)) return i;
    return null;
  };
  switch (key) {
    case "ArrowDown":
      return scan(from + 1, 1) ?? (enabled(from) ? from : scan(0, 1));
    case "ArrowUp":
      return from < 0 ? scan(n - 1, -1) : (scan(from - 1, -1) ?? (enabled(from) ? from : null));
    case "Home":
    case "PageUp":
      return scan(0, 1);
    case "End":
    case "PageDown":
      return scan(n - 1, -1);
    default:
      return null;
  }
}

/**
 * Type-to-find: the first enabled option after `from` whose label starts with `typed` (case and accents ignored),
 * wrapping round. Typing the same letter again moves on to the next match, like the browser's own dropdown.
 */
export function findTyped(typed: string, labels: string[], from: number, disabled: boolean[]): number | null {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = fold(typed);
  if (!q) return null;
  const same = [...q].every((c) => c === q[0]);
  const n = labels.length;
  // A longer word keeps matching the current option; a single (or repeated) letter moves past it.
  const start = same ? from + 1 : Math.max(from, 0);
  const needle = same ? q[0] : q;
  for (let k = 0; k < n; k++) {
    const i = (start + k + n) % n;
    if (!disabled[i] && fold(labels[i]).startsWith(needle)) return i;
  }
  return null;
}

export type Placement = { top: number; left: number; width: number; maxHeight: number; above: boolean };

/**
 * Where the list goes for a trigger at `rect` in a `vw` × `vh` window: below it, or above when there's more room
 * there and not enough below; as wide as the trigger (at least `minWidth`), kept inside the window.
 */
export function placeMenu(
  rect: { top: number; bottom: number; left: number; width: number },
  vw: number,
  vh: number,
  wanted: number,
  minWidth = 160,
  gap = 4,
  margin = 8,
): Placement {
  const below = vh - rect.bottom - gap - margin;
  const aboveRoom = rect.top - gap - margin;
  const above = below < Math.min(wanted, 200) && aboveRoom > below;
  const maxHeight = Math.max(80, Math.min(wanted, above ? aboveRoom : below));
  const width = Math.min(Math.max(rect.width, minWidth), vw - 2 * margin);
  const left = Math.min(Math.max(rect.left, margin), vw - margin - width);
  const top = above ? rect.top - gap - Math.min(wanted, maxHeight) : rect.bottom + gap;
  return { top, left, width, maxHeight, above };
}
