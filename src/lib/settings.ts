import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

// App settings live in the settings table on this PC (key -> JSON value).
export type SettingKey =
  | "stock.pexelsKey"
  | "stock.pixabayKey"
  | "stock.youtubeKey"
  | "buffer.key"
  // The Instagram / YouTube / TikTok channels Buffer found, saved when the key is tested.
  | "buffer.channels"
  // Which channel posts to each platform, whether it's on by default, and its rhythm.
  | "posting.defaults"
  // Secret for signing the public video links Buffer downloads from.
  | "media.secret";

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
