import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

// App settings live in the settings table on this PC (key -> JSON value).
// Shared by every band:
export type SettingKey =
  | "stock.pexelsKey"
  | "stock.pixabayKey"
  | "stock.youtubeKey"
  // Video hosting (S3-compatible storage Buffer downloads videos from), set in Settings; MEDIA_S3_* in .env is the fallback.
  | "video.hosting"
  // From before bands: moved to the first band on start (src/lib/bands.ts), then removed.
  | BandSettingKey
  | "setup.done"
  // A band's own settings: stored as `${key}@${bandId}` (see bandKey).
  | `${BandSettingKey}@${string}`;

/** Each band's own settings (.claude/docs/06-bands.md). */
export type BandSettingKey =
  | "buffer.key"
  // The Instagram / YouTube / TikTok channels Buffer found, saved when the key is tested.
  | "buffer.channels"
  // Which channel posts to each platform, whether it's on by default, and its rhythm.
  | "posting.defaults"
  // The last metrics sync: when, how many posts had numbers, which metric types each platform reported.
  | "metrics.lastSync"
  // false when the band only makes videos: posting screens and setup steps are hidden (src/lib/posting-mode.ts).
  | "posting.enabled";

/** The settings key for one band's setting. */
export const bandKey = (key: BandSettingKey, bandId: string) => `${key}@${bandId}` as const;

export async function getSetting<T = string>(key: SettingKey): Promise<T | null> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, key) });
  return (row?.value as T) ?? null;
}

export async function setSetting(key: SettingKey, value: unknown) {
  if (value === null || value === "") {
    await db.delete(schema.settings).where(eq(schema.settings.key, key));
    return;
  }
  await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

/** Show that a key is set without ever sending it back to the browser. */
export const maskKey = (key: string | null) => (key ? `••••${key.slice(-4)}` : null);
