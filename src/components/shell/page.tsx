"use client";

import { ViewTransition } from "react";

/**
 * Wraps a page's content so that moving between pages crossfades: the old page fades out and the new one fades in
 * rising a little (`.page` in globals.css). It goes in each page.tsx, not the layout, because the layout stays mounted.
 */
export function Page({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      {children}
    </ViewTransition>
  );
}
