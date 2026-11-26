"use client";

// Small window events so anything can open the quick search or the shortcuts list, or fold the sidebar.

export const openPalette = () => window.dispatchEvent(new Event("vg-palette"));
export const openShortcuts = () => window.dispatchEvent(new Event("vg-shortcuts"));

const RAIL = "vg-rail";

/** Whether the sidebar is folded to icons on wide windows (html[data-rail], set before paint by THEME_SCRIPT). */
export const isRail = () => document.documentElement.dataset.rail === "1";

export function toggleRail() {
  const next = !isRail();
  if (next) document.documentElement.dataset.rail = "1";
  else delete document.documentElement.dataset.rail;
  try {
    localStorage.setItem(RAIL, next ? "1" : "0");
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(RAIL));
}

export function subscribeRail(cb: () => void) {
  window.addEventListener(RAIL, cb);
  return () => window.removeEventListener(RAIL, cb);
}

/** True while typing in a field, so single-key shortcuts don't fire. */
export function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}
