/**
 * A list's filters kept in the address (?q=…&mood=…), so Back, a reload or a shared link come back to the same
 * list. Pure helpers here; the hook is useUrlFilters (src/lib/use-url-filters.ts).
 */

/** The values of `keys` in a query string (null when absent or empty). */
export function readFilters<K extends string>(search: string, keys: readonly K[]): Record<K, string | null> {
  const params = new URLSearchParams(search);
  const out = {} as Record<K, string | null>;
  for (const k of keys) out[k] = params.get(k) || null;
  return out;
}

/** The query string with `changes` applied (null or "" removes a key); other keys stay. "" when nothing's left. */
export function queryWith(search: string, changes: Record<string, string | null | undefined>): string {
  const params = new URLSearchParams(search);
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) continue;
    if (v === null || v === "") params.delete(k);
    else params.set(k, v);
  }
  const q = params.toString();
  return q ? `?${q}` : "";
}

/** Several values in one parameter (tags): "a,b" ↔ ["a", "b"]. */
export const listParam = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);
export const joinList = (values: string[]) => (values.length ? values.join(",") : null);

/** Whether any of the filters is on (for "Clear filters"). */
export const anyFilter = (values: Record<string, string | null>) => Object.values(values).some((v) => v !== null && v !== "");
