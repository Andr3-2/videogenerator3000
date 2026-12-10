"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * False while the server renders the page and while the browser hydrates it, true after. For text that depends on
 * the browser (dates in its language: the server formats them in its own, English, and React then finds different
 * text and stops with a hydration error).
 */
export function useInBrowser() {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}
