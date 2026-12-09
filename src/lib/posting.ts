// Posting choices shared by the browser and the server: per-platform defaults and the schedule maths.
import type { PlatformId } from "@/lib/platforms";

export const POST_PLATFORMS: PlatformId[] = ["instagram", "youtube", "tiktok"];
/** CSS colours (variables in globals.css, so TikTok's near-black turns grey in dark mode). */
export const PLATFORM_COLOR: Record<PlatformId, string> = {
  instagram: "var(--platform-instagram)",
  youtube: "var(--platform-youtube)",
  tiktok: "var(--platform-tiktok)",
};
export const PLATFORM_NAME: Record<PlatformId, string> = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok" };
/** The longest caption each platform takes. */
export const CAPTION_LIMITS: Record<PlatformId, number> = { instagram: 2200, tiktok: 2200, youtube: 5000 };
export const EVERY_DAYS = [1, 2, 3, 4, 7] as const;
export type EveryDays = (typeof EVERY_DAYS)[number];

export type PlatformDefaults = {
  /** The Buffer channel that posts to this platform (null: none connected). */
  channelId: string | null;
  /** Switched on for new posts. */
  on: boolean;
  everyDays: EveryDays;
  /** Local time of day, "HH:MM". */
  time: string;
  /** The caption last used, offered again next time. */
  caption: string;
};
export type PostingDefaults = Record<PlatformId, PlatformDefaults>;

export const DEFAULT_POSTING: PostingDefaults = {
  instagram: { channelId: null, on: true, everyDays: 3, time: "19:00", caption: "" },
  youtube: { channelId: null, on: true, everyDays: 3, time: "18:00", caption: "" },
  tiktok: { channelId: null, on: true, everyDays: 2, time: "20:00", caption: "" },
};

export function withPostingDefaults(saved: Partial<Record<PlatformId, Partial<PlatformDefaults>>> | null): PostingDefaults {
  return {
    instagram: { ...DEFAULT_POSTING.instagram, ...saved?.instagram },
    youtube: { ...DEFAULT_POSTING.youtube, ...saved?.youtube },
    tiktok: { ...DEFAULT_POSTING.tiktok, ...saved?.tiktok },
  };
}

export const everyLabel = (d: number) => (d === 1 ? "Every day" : d === 7 ? "Every week" : `Every ${d} days`);

/**
 * The times `count` videos go out on one platform: on `startDate` (local, "YYYY-MM-DD") at `time`, then every
 * `everyDays` days. A first slot that has already passed (or is under 5 minutes away) moves to the next day.
 */
export function scheduleTimes(count: number, startDate: string, time: string, everyDays: number, now = new Date()): Date[] {
  const [y, m, d] = startDate.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const first = new Date(y, m - 1, d, hh, mm, 0, 0);
  while (first.getTime() < now.getTime() + 5 * 60_000) first.setDate(first.getDate() + 1);
  return Array.from({ length: count }, (_, i) => {
    const t = new Date(first);
    t.setDate(t.getDate() + i * everyDays);
    return t;
  });
}

/** "YYYY-MM-DD" for a local date. */
export function localDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** How a set of posts gets new times in one go (Posts page → Change dates). Times are local to the browser. */
export type DateChange =
  | { kind: "shift"; days: number; hours: number; minutes: number }
  | { kind: "respace"; startDate: string; time: string; everyDays: number }
  | { kind: "time"; time: string };

/**
 * New times for `posts` under `change`, keyed by post id.
 * - shift: every post moves by the same amount.
 * - respace: each platform's posts, in their current order, go out from `startDate` at `time`, every `everyDays` days.
 * - time: each post keeps its day and gets the new time of day.
 */
export function changeTimes(posts: { id: string; platform: PlatformId; scheduledAt: string }[], change: DateChange, now = new Date()): Map<string, Date> {
  const out = new Map<string, Date>();
  if (change.kind === "shift") {
    // Days are calendar days (19:00 stays 19:00 across a clock change); hours and minutes are real time.
    const ms = (change.hours * 60 + change.minutes) * 60_000;
    for (const p of posts) {
      const t = new Date(p.scheduledAt);
      t.setDate(t.getDate() + change.days);
      out.set(p.id, new Date(t.getTime() + ms));
    }
  } else if (change.kind === "time") {
    const [hh, mm] = change.time.split(":").map(Number);
    for (const p of posts) {
      const t = new Date(p.scheduledAt);
      t.setHours(hh, mm, 0, 0);
      out.set(p.id, t);
    }
  } else {
    for (const platform of POST_PLATFORMS) {
      const mine = posts.filter((p) => p.platform === platform).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.id.localeCompare(b.id));
      const times = scheduleTimes(mine.length, change.startDate, change.time, change.everyDays, now);
      mine.forEach((p, i) => out.set(p.id, times[i]));
    }
  }
  return out;
}
