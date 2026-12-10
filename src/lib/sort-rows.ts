// Sorting a table by a column (`components/ui/data-table.tsx`), the same on every page: clicking a column sorts by it
// (numbers and dates biggest first, words A to Z), clicking it again turns the order round. Empty values go last
// either way. Kept in the address as `?sort=likes` or `?sort=-likes`... see `parseSort`/`sortParam`.

export type SortDir = "asc" | "desc";
export type Sort = { key: string; dir: SortDir };
export type SortValue = number | string | null | undefined;

/** "-likes" → likes, biggest first... the direction marked against the column's natural one. */
export function parseSort(param: string | null | undefined, natural: (key: string) => SortDir, fallback: Sort): Sort {
  if (!param) return fallback;
  const flipped = param.startsWith("-");
  const key = flipped ? param.slice(1) : param;
  if (!key) return fallback;
  const dir = natural(key);
  return { key, dir: flipped ? (dir === "asc" ? "desc" : "asc") : dir };
}

/** The address form of a sort: the key alone in its natural direction, with "-" when turned round. */
export const sortParam = (s: Sort, natural: (key: string) => SortDir) => (s.dir === natural(s.key) ? s.key : `-${s.key}`);

/** A column clicked: the same one turns round; another starts in its natural direction. */
export const nextSort = (current: Sort, key: string, natural: SortDir): Sort =>
  current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: natural };

/** Rows sorted by `value` (a copy; ties keep their order). Empty values (null, undefined, "") go last both ways. */
export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  const empty = (v: SortValue) => v === null || v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      const ea = empty(a.v);
      const eb = empty(b.v);
      if (ea || eb) return ea === eb ? a.i - b.i : ea ? 1 : -1;
      const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : collator.compare(String(a.v), String(b.v));
      return (dir === "asc" ? c : -c) || a.i - b.i;
    })
    .map((x) => x.row);
}
