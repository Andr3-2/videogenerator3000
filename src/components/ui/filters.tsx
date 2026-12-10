"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// The filters on every list: a bar of chips (with how many each shows), then "Clear filters" when one is on, and the
// same message when nothing matches. Categories (a kind, a mood, a platform) pick one, "All" first; tags can be
// combined. Lists keep their filters in the address (useUrlFilters).

/** The row of filters: a search box, chip groups, a dropdown, then Clear filters when one is on. */
export function FilterBar({ children, active, onClear, className }: { children: React.ReactNode; active: boolean; onClear: () => void; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {children}
      {active && (
        <Button variant="ghost" size="sm" onClick={onClear}>
          <X aria-hidden /> Clear filters
        </Button>
      )}
    </div>
  );
}

/** Chips that belong together: one choice (a category) or several (tags). */
export function FilterGroup({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {children}
    </div>
  );
}

export function FilterChip({
  active,
  onClick,
  label,
  count,
  warn,
  dot,
}: {
  active: boolean;
  onClick: () => void;
  label: React.ReactNode;
  /** How many it shows. */
  count?: number;
  /** Something needs doing (clips without a mood). */
  warn?: boolean;
  /** A colour dot before the label (a platform). */
  dot?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap",
        active ? "border-primary bg-primary text-primary-foreground" : warn ? "border-amber-300 bg-amber-50 text-amber-900" : "hover:bg-secondary",
      )}
    >
      {dot && <span className="size-2.5 rounded-full" style={{ background: dot }} aria-hidden />}
      {label}
      {typeof count === "number" && <span className={cn("text-xs tabular-nums", active ? "opacity-70" : "text-muted-foreground")}>{count}</span>}
    </button>
  );
}

/** The list is empty because of the filters: say so, and offer to clear them. */
export function NoMatches({ what, onClear, className }: { what: string; onClear: () => void; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground", className)}>
      No {what} match these filters.
      <Button variant="outline" size="sm" onClick={onClear}>
        <X aria-hidden /> Clear filters
      </Button>
    </div>
  );
}
