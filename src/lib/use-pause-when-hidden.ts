"use client";

import { useLayoutEffect } from "react";

type Pausable = { pause: () => void; play?: () => unknown };

/**
 * Next.js keeps pages you leave mounted but hidden (React <Activity>), so audio and video keep playing.
 * This pauses the media when the page is hidden or unmounted. With `resume`, it starts playing again
 * when the page is shown (for looping previews that have no controls of their own).
 */
export function usePauseWhenHidden(ref: React.RefObject<Pausable | null>, { resume = false } = {}) {
  useLayoutEffect(() => {
    const media = ref.current;
    if (resume && media?.play) {
      try {
        const played = media.play();
        if (played instanceof Promise) played.catch(() => undefined); // the browser may block autoplay
      } catch {
        /* not ready yet: autoPlay covers the first mount */
      }
    }
    return () => {
      // Read the ref now, not at setup: the element may only have appeared after the data loaded.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ref.current?.pause();
    };
  }, [ref, resume]);
}
