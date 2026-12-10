"use client";

import { ViewTransition } from "react";

/** The content column of every page: centred, at most 72rem (1152 px) wide. Pages don't set their own width. */
export const PAGE_WIDTH = "mx-auto w-full max-w-6xl";

/**
 * Wraps a page's content so that moving between pages crossfades: the old page fades out and the new one fades in
 * rising a little (`.page` in globals.css). It goes in each page.tsx, not the layout, because the layout stays mounted.
 * It also gives every page the same content width (PAGE_WIDTH).
 */
export function Page({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <div className={PAGE_WIDTH}>{children}</div>
    </ViewTransition>
  );
}
