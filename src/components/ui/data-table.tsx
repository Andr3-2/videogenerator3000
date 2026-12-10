"use client";

import { Fragment } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, LayoutGrid, List } from "lucide-react";
import { SelectBox, type SelectionState } from "@/components/ui/selection";
import { nextSort, parseSort, sortParam, sortRows, type Sort, type SortDir, type SortValue } from "@/lib/sort-rows";
import { useUrlFilters } from "@/lib/use-url-filters";
import { cn } from "@/lib/utils";

export type Column<T> = {
  key: string;
  label: string;
  cell: (row: T) => React.ReactNode;
  /** Given: the column sorts by this when its heading is clicked. */
  sortValue?: (row: T) => SortValue;
  /** Which way a first click sorts: numbers and dates "desc" (the default for them), words "asc". */
  natural?: SortDir;
  align?: "left" | "right";
  /** Hidden heading (a column of buttons). */
  hideLabel?: boolean;
  className?: string;
};

const naturalOf = <T,>(columns: Column<T>[]) => (key: string) => columns.find((c) => c.key === key)?.natural ?? "desc";

/** A table's rows sorted by the column in the address (`?sort=likes`, `?sort=-likes` for the other way round). */
export function useSortedRows<T>(rows: readonly T[], columns: Column<T>[], fallback: Sort) {
  const [filters, setFilters] = useUrlFilters(["sort"] as const);
  const natural = naturalOf(columns);
  const parsed = parseSort(filters.sort, natural, fallback);
  const col = columns.find((c) => c.key === parsed.key && c.sortValue) ?? columns.find((c) => c.key === fallback.key);
  const sort = col ? parsed : fallback;
  const sorted = col?.sortValue ? sortRows(rows, col.sortValue, sort.dir) : [...rows];
  const onSort = (key: string) => {
    const next = nextSort(sort, key, natural(key));
    const same = next.key === fallback.key && next.dir === fallback.dir;
    setFilters({ sort: same ? null : sortParam(next, natural) });
  };
  return { sorted, sort, onSort };
}

/**
 * The app's table for anything with numbers to compare (Dashboard, Videos and Posts as a list): click a heading to
 * sort by it, again to turn it round. With `sel`, a tick box per row (Shift-click for a range) and one in the heading.
 * `expanded` adds a full-width row under a row (details).
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  sort,
  onSort,
  sel,
  selectable,
  expanded,
  label,
  minWidth = 640,
  rowLabel,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  sort: Sort;
  onSort: (key: string) => void;
  sel?: SelectionState;
  selectable?: (row: T) => boolean;
  expanded?: (row: T) => React.ReactNode;
  label: string;
  minWidth?: number;
  rowLabel?: (row: T) => string;
}) {
  const span = columns.length + (sel ? 1 : 0);
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm" style={{ minWidth }} aria-label={label}>
        <thead className="border-b bg-secondary/50 text-left text-xs text-muted-foreground">
          <tr>
            {sel && (
              <th className="w-10 px-3 py-2">
                <SelectBox
                  checked={sel.all === "all"}
                  indeterminate={sel.all === "some"}
                  onChange={() => sel.setAll(sel.all !== "all")}
                  label={sel.all === "all" ? "Untick all" : "Select all"}
                />
              </th>
            )}
            {columns.map((c) => {
              const active = sort.key === c.key;
              const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                  className={cn("px-3 py-2 font-medium", c.align === "right" && "text-right", c.className)}
                >
                  {c.hideLabel ? (
                    <span className="sr-only">{c.label}</span>
                  ) : c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => onSort(c.key)}
                      className={cn(
                        "-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        c.align === "right" && "flex-row-reverse",
                        active && "text-foreground",
                      )}
                    >
                      {c.label}
                      <Icon className={cn("size-3.5", !active && "opacity-40")} aria-hidden />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const key = rowKey(r);
            const more = expanded?.(r);
            const can = sel && (selectable?.(r) ?? true);
            return (
              <Fragment key={key}>
                <tr className={cn("border-b last:border-b-0 hover:bg-secondary/30", sel?.isPicked(key) && "bg-primary/5")}>
                  {sel && (
                    <td className="px-3 py-2.5">
                      {can && <SelectBox checked={sel.isPicked(key)} onChange={(on, shift) => sel.toggle(key, on, shift)} label={`Select ${rowLabel?.(r) ?? "row"}`} />}
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-3 py-2.5", c.align === "right" && "text-right tabular-nums", c.className)}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
                {more && (
                  <tr className="border-b bg-secondary/30 last:border-b-0">
                    <td colSpan={span} className="px-3 py-2.5">
                      {more}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export type ListView = "grid" | "list";

/** Cards or a table, for lists that have both (Videos, Posts). Kept in the address as `?view=list`. */
export function useListView(fallback: ListView = "grid") {
  const [filters, setFilters] = useUrlFilters(["view"] as const);
  const view: ListView = filters.view === "grid" || filters.view === "list" ? filters.view : fallback;
  return [view, (v: ListView) => setFilters({ view: v === fallback ? null : v })] as const;
}

/** The cards / list switch, next to a list's filters. */
export function ViewSwitch({
  value,
  onChange,
  labels = { grid: "Cards", list: "List" },
}: {
  value: ListView;
  onChange: (v: ListView) => void;
  labels?: Record<ListView, string>;
}) {
  const opts = [
    { v: "grid" as const, Icon: LayoutGrid },
    { v: "list" as const, Icon: List },
  ];
  return (
    <div role="group" aria-label="Show as" className="inline-flex h-9 shrink-0 gap-0.5 rounded-md border bg-card p-0.5">
      {opts.map(({ v, Icon }) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          title={labels[v]}
          onClick={() => onChange(v)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-2.5 text-sm transition-colors [&_svg]:size-4",
            value === v ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
          )}
        >
          <Icon aria-hidden />
          <span className="max-sm:sr-only">{labels[v]}</span>
        </button>
      ))}
    </div>
  );
}
