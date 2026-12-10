"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { queryWith, readFilters } from "@/lib/url-filters";

const EVENT = "vg3000:url-filters";
const subscribe = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(EVENT, cb);
  };
};

/**
 * This page's path and the last query it saw there. The path is claimed once the page is on screen (an effect), not
 * on its first render: a link renders the new page before Next updates the address, and a prefetched page renders
 * hidden, so the address then still belongs to another page. Claiming it there left the filters deaf until a reload.
 */
function pageAddress() {
  let path: string | null = null;
  let search = "";
  return {
    read() {
      if (path !== null && window.location.pathname === path) search = window.location.search;
      return search;
    },
    /** Called once the page is showing: true when this just claimed the path. */
    claim() {
      if (path !== null) return false;
      path = window.location.pathname;
      return true;
    },
    path: () => path,
  };
}

/**
 * A list's filters, kept in the address: read from it, and written back (replacing the entry, so Back leaves the page
 * rather than stepping through every keystroke). Next keeps left pages mounted: a page only follows the address while
 * it's on its own path, so another page's ?q= doesn't filter it.
 */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const [mine] = useState(pageAddress);
  const search = useSyncExternalStore(subscribe, mine.read, () => "");
  // Effects run after Next has written the new address, and only while the page is shown.
  useEffect(() => {
    if (mine.claim()) window.dispatchEvent(new Event(EVENT));
  }, [mine]);
  const keyList = keys.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyList stands for keys
  const values = useMemo(() => readFilters(search, keys), [search, keyList]);
  const set = useCallback(
    (changes: Partial<Record<K, string | null>>) => {
      const path = mine.path() ?? (mine.claim(), mine.path());
      if (window.location.pathname !== path) return;
      window.history.replaceState(window.history.state, "", path + queryWith(window.location.search, changes) + window.location.hash);
      window.dispatchEvent(new Event(EVENT));
    },
    [mine],
  );
  return [values, set] as const;
}
