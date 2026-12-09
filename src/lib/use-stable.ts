"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A callback that keeps one identity for the component's life but always runs the latest code: for memoised children
 * (so they aren't redrawn just because the parent was) and for listeners added once. Call it from events and effects,
 * not while rendering.
 */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
