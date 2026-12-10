"use client";

import { useSyncExternalStore } from "react";
import type { Activity } from "@/lib/activity";
import type { BandJson } from "@/lib/bands";

// One poll of /api/status shared by everything in the shell: every 3 s while something is in progress, otherwise every 15 s,
// and not at all while the tab is hidden (it catches up as soon as you come back).

export type BuildStatus = {
  id: string;
  bandId: string | null;
  mode: "batch" | "single" | "lyric";
  status: string;
  title: string;
  total: number;
  done: number;
  failed: number;
  href: string;
};
export type AppStatus = {
  /** The band picked in the menu, and every band that isn't archived. */
  band: BandJson;
  bands: BandJson[];
  activity: Activity[];
  rendering: number;
  builds: BuildStatus[];
  failedPosts: { id: string; bandId: string | null; platform: "instagram" | "youtube" | "tiktok"; error: string | null; videoId: string | null }[];
  setup: {
    done: boolean;
    songs: number;
    styles: number;
    clips: number;
    stock: boolean;
    buffer: boolean;
    /** False when the band only makes videos (src/lib/posting-mode.ts): posting screens and setup steps are hidden. */
    posting: boolean;
    hosting: boolean;
  };
};

let current: AppStatus | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight = false;
let lastText = "";
const listeners = new Set<() => void>();

async function poll() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (document.hidden || inFlight) return schedule();
  inFlight = true;
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    if (res.ok) {
      // Only tell the app when something changed: every sidebar count and page using the status redraws otherwise.
      const text = await res.text();
      if (text !== lastText) {
        lastText = text;
        current = JSON.parse(text);
        listeners.forEach((l) => l());
      }
    }
  } catch {
    // the server is restarting; try again later
  } finally {
    inFlight = false;
    schedule();
  }
}

function schedule() {
  if (timer || !listeners.size) return;
  // Faster while anything is in progress (renders, downloads, cuts, analysis, posts going out).
  const busy = !!current && (current.rendering > 0 || current.activity.some((a) => a.status === "running"));
  timer = setTimeout(poll, busy ? 3000 : 15000);
}

const onVisible = () => {
  if (!document.hidden) poll();
};

function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", onVisible);
    poll();
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size) {
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
}

/** Ask for fresh numbers now (after starting a batch, retrying a post, finishing a setup step…). */
export function refreshStatus() {
  if (listeners.size) poll();
}

export function useAppStatus() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/** How many setup steps are done: of the 6 the wizard counts, or 4 when the band doesn't post (no Buffer, no video hosting). */
export function setupProgress(s: AppStatus["setup"]) {
  const steps = [...(s.posting ? [s.buffer, s.hosting] : []), s.stock || s.clips > 0, s.clips > 0, s.styles > 0, s.songs > 0];
  return { done: steps.filter(Boolean).length, total: steps.length };
}
