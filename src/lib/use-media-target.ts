"use client";

import { useEffect, useState } from "react";
import type { MediaTarget } from "@/lib/media-target";

/**
 * The player a ref points at, as state: it may only appear after this mounts (once its data loads) or be replaced (a
 * new source remounts it), so it's checked a few times a second.
 */
export function useMediaTarget(target: React.RefObject<MediaTarget | null>) {
  const [el, setEl] = useState<MediaTarget | null>(null);
  useEffect(() => {
    const check = () => setEl((prev) => (prev === target.current ? prev : target.current));
    const first = requestAnimationFrame(check);
    const t = setInterval(check, 400);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(t);
    };
  }, [target]);
  return el;
}
