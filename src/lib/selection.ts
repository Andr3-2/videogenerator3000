// Selecting several items in a list, the same on every page (`useSelection`, `components/ui/selection.tsx`):
// a click ticks or unticks one; Shift-click sets everything from the last one clicked to this one the same way.

export type Selection = { picked: ReadonlySet<string>; anchor: string | null };

export const noSelection: Selection = { picked: new Set(), anchor: null };

/**
 * `id` clicked (ticked when `on`), in a list showing `ids` in order. With `shift` and an anchor still on screen,
 * the whole stretch between them follows; `selectable` leaves out items that can't be picked (a post already sent).
 */
export function clickSelect(
  s: Selection,
  ids: readonly string[],
  id: string,
  on: boolean,
  shift: boolean,
  selectable: (id: string) => boolean = () => true,
): Selection {
  const next = new Set(s.picked);
  const at = ids.indexOf(id);
  const from = shift && s.anchor !== null ? ids.indexOf(s.anchor) : -1;
  const stretch = from >= 0 && at >= 0 ? ids.slice(Math.min(from, at), Math.max(from, at) + 1) : [id];
  for (const x of stretch) {
    if (!selectable(x)) continue;
    if (on) next.add(x);
    else next.delete(x);
  }
  return { picked: next, anchor: id };
}

/** Tick or untick many at once (Select all, a group's box). */
export function setMany(s: Selection, ids: readonly string[], on: boolean): Selection {
  const next = new Set(s.picked);
  for (const x of ids) {
    if (on) next.add(x);
    else next.delete(x);
  }
  return { picked: next, anchor: s.anchor };
}

/** What's picked among `ids` (what's on screen now), in screen order: a filter can hide picked items. */
export const pickedIn = (s: Selection, ids: readonly string[]) => ids.filter((x) => s.picked.has(x));

/** For a Select all box: none, some (indeterminate) or all of `ids` picked. */
export function allState(s: Selection, ids: readonly string[]): "none" | "some" | "all" {
  const n = pickedIn(s, ids).length;
  return n === 0 ? "none" : n === ids.length ? "all" : "some";
}
