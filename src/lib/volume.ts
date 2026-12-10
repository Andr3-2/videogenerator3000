/**
 * One volume for the whole app, kept in the browser (localStorage): changing it on any player (the volume slider,
 * scrolling over a preview) is remembered, and every player that starts or appears uses it.
 */
const KEY = "vg3000.volume";
const EVENT = "vg3000:volume";

/** A stored value as a volume (0–1), or null when there's none or it isn't one. */
export function parseVolume(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const v = Number(raw);
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : null;
}

export function savedVolume(): number | null {
  try {
    return parseVolume(localStorage.getItem(KEY));
  } catch {
    return null; // storage blocked (private window settings)
  }
}

/** Remember the volume the user chose, and tell the players already on the page. */
export function saveVolume(v: number) {
  const value = Math.round(Math.min(Math.max(v, 0), 1) * 100) / 100;
  try {
    localStorage.setItem(KEY, String(value));
  } catch {
    /* not remembered, still applied */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
}

/** Calls `cb` with the new volume when it's changed on this page or in another tab. Returns a cleanup. */
export function onVolumeSaved(cb: (v: number) => void) {
  const local = (e: Event) => cb((e as CustomEvent<number>).detail);
  const other = (e: StorageEvent) => {
    const v = e.key === KEY ? parseVolume(e.newValue) : null;
    if (v !== null) cb(v);
  };
  window.addEventListener(EVENT, local);
  window.addEventListener("storage", other);
  return () => {
    window.removeEventListener(EVENT, local);
    window.removeEventListener("storage", other);
  };
}

/**
 * Plain <audio>/<video> elements anywhere in the app take the saved volume as they start playing (Remotion's
 * players get it from MediaControls). Muted elements (silent previews) stay muted. Returns a cleanup.
 */
export function installVolumeMemory() {
  const onPlay = (e: Event) => {
    const el = e.target;
    const v = savedVolume();
    if (v === null || !(el instanceof HTMLMediaElement) || el.muted) return;
    if (Math.abs(el.volume - v) > 0.001) el.volume = v;
  };
  document.addEventListener("play", onPlay, true); // media events don't bubble: listen on the way down
  return () => document.removeEventListener("play", onPlay, true);
}
