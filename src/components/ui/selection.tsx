"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { allState, clickSelect, noSelection, pickedIn, setMany, type Selection } from "@/lib/selection";
import { cn } from "@/lib/utils";

/**
 * Several items picked in a list (`ids`: what's on screen, in order). A click ticks one, Shift-click a stretch;
 * `picked` only counts what's still on screen, so a filter never acts on hidden items.
 */
export function useSelection(ids: readonly string[], selectable?: (id: string) => boolean) {
  const [s, setS] = useState<Selection>(noSelection);
  const can = selectable ?? (() => true);
  const pickable = ids.filter(can);
  const picked = pickedIn(s, pickable);
  return {
    picked,
    count: picked.length,
    isPicked: (id: string) => s.picked.has(id),
    toggle: (id: string, on: boolean, shift: boolean) => setS(clickSelect(s, ids, id, on, shift, can)),
    setSome: (some: string[], on: boolean) => setS(setMany(s, some.filter(can), on)),
    all: allState(s, pickable),
    setAll: (on: boolean) => setS(on ? setMany(s, pickable, true) : noSelection),
    clear: () => setS(noSelection),
    pickable: pickable.length,
  };
}
export type SelectionState = ReturnType<typeof useSelection>;

/** The tick box on a card, row or group. Shift-click ticks the stretch from the last one clicked. */
export function SelectBox({
  checked,
  indeterminate = false,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (on: boolean, shift: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = indeterminate;
      }}
      // onClick, not onChange, to read Shift; React keeps the box in step with `checked`.
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked, e.shiftKey);
      }}
      onChange={() => {}}
      className={cn("size-4 shrink-0 cursor-pointer accent-primary", className)}
    />
  );
}

/**
 * The bar above a list where several items can be picked: Select all, how many are picked, the actions for them
 * and × to clear. Stays at the top while the list scrolls. Without a selection it says how to pick.
 */
export function SelectionBar({
  sel,
  what,
  hint,
  children,
  className,
}: {
  sel: SelectionState;
  /** Plural: "clips", "videos", "posts". */
  what: string;
  hint?: string;
  /** The actions, shown while something is picked. */
  children?: React.ReactNode;
  className?: string;
}) {
  if (!sel.pickable) return null;
  return (
    <div
      className={cn(
        "sticky top-2 z-10 flex min-h-11 flex-wrap items-center gap-2 rounded-lg border bg-card/95 px-2.5 py-1 text-sm shadow-sm backdrop-blur",
        sel.count > 0 && "border-primary",
        className,
      )}
    >
      <label className="flex cursor-pointer items-center gap-2">
        <SelectBox
          checked={sel.all === "all"}
          indeterminate={sel.all === "some"}
          onChange={() => sel.setAll(sel.all !== "all")}
          label={sel.all === "all" ? `Untick all ${what}` : `Select all ${what}`}
        />
        {sel.count ? `${sel.count} selected` : "Select all"}
      </label>
      {sel.count > 0 ? (
        <span className="ml-auto flex flex-wrap items-center gap-1 animate-rise-in">
          {children}
          <Button size="icon" variant="ghost" aria-label="Clear selection" title="Clear selection" onClick={sel.clear}>
            <X aria-hidden />
          </Button>
        </span>
      ) : (
        <span className="ml-auto text-xs text-muted-foreground">{hint ?? `Tick ${what} to change them together. Shift-click selects a range.`}</span>
      )}
    </div>
  );
}
