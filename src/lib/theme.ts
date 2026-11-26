"use client";

import { THEME_KEY as KEY } from "./theme-script";

// Light / Dark / System. The choice lives in localStorage ("vg-theme"); the inline script in layout.tsx (THEME_SCRIPT)
// applies it before the first paint, so pages never flash white in dark mode.

export type ThemeChoice = "light" | "dark" | "system";
const EVENT = "vg-theme-change";


function read(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

/** Whether the page is dark right now (the saved choice, or the system setting under "system"). */
export function isDark() {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

function apply() {
  const t = read();
  const dark = t === "dark" || (t === "system" && media().matches);
  const root = document.documentElement;
  // Switch colours in one frame: no transitions while the theme flips.
  root.classList.add("theme-switching");
  root.classList.toggle("dark", dark);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
  window.dispatchEvent(new Event(EVENT));
}

export function setTheme(t: ThemeChoice) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    // storage can be unavailable; the choice then lasts until reload
  }
  apply();
}

/** For useSyncExternalStore: fires when the choice or the system setting changes. */
export function subscribeTheme(cb: () => void) {
  const m = media();
  const onSystem = () => {
    if (read() === "system") apply();
  };
  m.addEventListener("change", onSystem);
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    m.removeEventListener("change", onSystem);
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export const getThemeChoice = read;
export const getServerThemeChoice = (): ThemeChoice => "system";

/** A CSS variable's current value (for canvases, which can't use var()). */
export function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
