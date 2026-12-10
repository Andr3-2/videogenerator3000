"use client";

import { Check, Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { onSpaceKey } from "@/components/player-surface";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FilterBar, FilterChip, FilterGroup, NoMatches } from "@/components/ui/filters";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";

/** One thing to pick: a song, a video, a caption style. */
export type PickerItem = {
  id: string;
  name: string;
  /** Under the name (a length, the tags). */
  meta?: React.ReactNode;
  /** A picture above the name (a thumbnail); without one the card is the name and an icon. */
  thumb?: React.ReactNode;
  /** Shown but can't be picked, with the reason (a song not analysed yet). */
  disabledReason?: string;
  /** Tag ids, for the tag chips. */
  tags?: string[];
};

/**
 * The picker of every Generate step (song, video, caption style): a search by name, tag chips when the items have
 * tags (several can be combined), the step's buttons (`action`, Back / Next) on the right of that row, then a grid
 * of cards. Picking never moves on by itself: Next does. The chosen one has a ring and a tick; with `multiple`, the
 * ones picked are numbered in the order picked (the order they're used in). Click a picked card again to unpick it
 * (multiple only). With `preview`, Space (or the eye on a card) opens the focused or picked item in a player.
 */
export function AssetPicker({
  items,
  what,
  value,
  onPick,
  multiple = false,
  tags = [],
  icon,
  minCard = 130,
  empty,
  action,
  preview,
}: {
  items: PickerItem[];
  /** Plural, for the search label and the "nothing matches" message: "songs". */
  what: string;
  /** The picked ids, in order. */
  value: string[];
  onPick: (id: string) => void;
  multiple?: boolean;
  /** The tags to filter by (only those some item has are shown, most used first). */
  tags?: { id: string; name: string }[];
  /** For cards without a picture. */
  icon?: React.ReactNode;
  /** The narrowest a card gets, in px. */
  minCard?: number;
  /** Shown when there's nothing at all to pick. */
  empty: React.ReactNode;
  /** The step's buttons, on the right of the search row. */
  action?: React.ReactNode;
  /** The item in a player (video, song), for Space and the eye button. */
  preview?: (item: PickerItem) => React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState<PickerItem | null>(null);
  const grid = useRef<HTMLUListElement>(null);
  const latest = useRef({ items, value });
  useEffect(() => {
    latest.current = { items, value };
  });

  // Space: preview the focused card, else the last one picked. Off while the preview is open, so its player owns Space.
  const canPreview = Boolean(preview);
  useEffect(() => {
    if (!canPreview || previewing) return;
    return onSpaceKey(() => {
      const { items, value } = latest.current;
      const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-pick-id]");
      const id = focused && grid.current?.contains(focused) ? focused.dataset.pickId : value[value.length - 1];
      const item = items.find((i) => i.id === id);
      if (item && !item.disabledReason) setPreviewing(item);
    });
  }, [canPreview, previewing]);

  const toolbarRow = (children: React.ReactNode) => (
    <div className="flex flex-wrap items-start justify-between gap-3">
      {children}
      {action && <div className="ml-auto flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
  if (!items.length) return toolbarRow(<div className="text-sm text-muted-foreground">{empty}</div>);

  const q = query.trim().toLowerCase();
  const named = items.filter((i) => !q || i.name.toLowerCase().includes(q));
  const used = tags
    .map((t) => ({ ...t, count: named.filter((i) => i.tags?.includes(t.id)).length }))
    .filter((t) => t.count > 0 || picked.includes(t.id))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const shown = named.filter((i) => picked.every((t) => i.tags?.includes(t)));
  const clear = () => {
    setQuery("");
    setPicked([]);
  };

  return (
    <div className="flex flex-col gap-3">
      {toolbarRow(
        <FilterBar active={!!q || picked.length > 0} onClear={clear} className="min-w-0 flex-1">
          <SearchField value={query} onChange={setQuery} label={`Search ${what}`} placeholder="Search by name" />
          {used.length > 0 && (
            <FilterGroup label="Tags (pick several)">
              {used.map((t) => (
                <FilterChip
                  key={t.id}
                  active={picked.includes(t.id)}
                  onClick={() => setPicked((p) => (p.includes(t.id) ? p.filter((x) => x !== t.id) : [...p, t.id]))}
                  label={t.name}
                  count={t.count}
                />
              ))}
            </FilterGroup>
          )}
        </FilterBar>,
      )}
      {shown.length === 0 ? (
        <NoMatches what={what} onClear={clear} />
      ) : (
        <ul ref={grid} className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minCard}px, 1fr))` }}>
          {shown.map((item) => {
            const order = value.indexOf(item.id);
            const on = order >= 0;
            return (
              <li key={item.id} className="group relative">
                <button
                  type="button"
                  data-pick-id={item.id}
                  aria-pressed={on}
                  disabled={!!item.disabledReason}
                  title={item.disabledReason}
                  onClick={() => onPick(item.id)}
                  className={cn(
                    "relative flex h-full w-full flex-col gap-1.5 rounded-lg border bg-card p-1.5 text-left text-sm transition-shadow disabled:cursor-not-allowed disabled:opacity-50",
                    on ? "border-primary ring-2 ring-primary" : "hover:shadow-md enabled:hover:border-foreground/40",
                  )}
                >
                  {on && (
                    <span className="absolute top-2.5 right-2.5 z-10 grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums shadow">
                      {multiple && value.length > 1 ? order + 1 : <Check className="size-4" aria-label="Picked" />}
                    </span>
                  )}
                  {item.thumb ? (
                    <span className="block overflow-hidden rounded-md bg-black">{item.thumb}</span>
                  ) : (
                    icon && <span className="grid h-14 place-items-center rounded-md bg-secondary text-muted-foreground">{icon}</span>
                  )}
                  <span className="truncate px-1 font-medium">{item.name}</span>
                  {(item.meta || item.disabledReason) && (
                    <span className="truncate px-1 pb-0.5 text-xs text-muted-foreground">{item.disabledReason ?? item.meta}</span>
                  )}
                </button>
                {preview && !item.disabledReason && (
                  <button
                    type="button"
                    aria-label={`Preview ${item.name}`}
                    title="Preview (Space)"
                    onClick={() => setPreviewing(item)}
                    className="absolute top-2.5 left-2.5 z-10 grid size-7 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Eye className="size-4" aria-hidden />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {preview && (
        <Dialog open={!!previewing} onClose={() => setPreviewing(null)} title={previewing?.name ?? ""} className="w-[min(30rem,calc(100vw-2rem))]">
          {previewing && preview(previewing)}
          {previewing && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Space plays or pauses, Esc closes.</p>
              {!value.includes(previewing.id) && (
                <Button
                  onClick={() => {
                    onPick(previewing.id);
                    setPreviewing(null);
                  }}
                >
                  <Check aria-hidden /> Pick this one
                </Button>
              )}
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
