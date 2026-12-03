import { asc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { BAND_COLORS } from "@/lib/band-colors";
import type { BufferChannel } from "@/lib/buffer";
import { bandKey, getSetting, setSetting, type BandSettingKey } from "@/lib/settings";
import { PLACEHOLDER_ARTIST } from "@/lib/setup-flow";

// Bands (workspaces): .claude/docs/06-bands.md. Used by the web app and the worker; the band picked in the browser is
// read in current-band.ts (it needs the request's cookies).

export type Band = typeof schema.bands.$inferSelect;
type SavedChannels = { organizationId: string; channels: BufferChannel[] }[];

const BAND_KEYS: BandSettingKey[] = ["buffer.key", "buffer.channels", "posting.defaults", "metrics.lastSync"];

export { BAND_COLORS };

let ready: Promise<void> | null = null;

/**
 * Make sure there's a band, once per process. Upgrading from before bands: the first band is named after the YouTube
 * channel Buffer reports (else "My band"), the old app-wide Buffer settings move to it, and every song, build and post
 * without a band joins it. Under a database lock, so the web app and the worker starting together make one band.
 */
export function ensureBands() {
  ready ??= upgrade().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

async function upgrade() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(732001)`);
    let [first] = await tx.select().from(schema.bands).orderBy(asc(schema.bands.createdAt)).limit(1);
    if (!first) {
      const channels = ((await getSetting<SavedChannels>("buffer.channels")) ?? []).flatMap((o) => o.channels);
      const named = channels.find((c) => c.service === "youtube") ?? channels[0];
      [first] = await tx
        .insert(schema.bands)
        .values({ name: named?.displayName || named?.name || PLACEHOLDER_ARTIST, setupDone: !!(await getSetting<boolean>("setup.done")) })
        .returning();
      for (const key of BAND_KEYS) {
        const value = await getSetting<unknown>(key);
        if (value !== null) await setSetting(bandKey(key, first.id), value);
        await setSetting(key, null);
      }
      await setSetting("setup.done", null);
    }
    await tx.update(schema.songs).set({ bandId: first.id }).where(isNull(schema.songs.bandId));
    await tx.update(schema.builds).set({ bandId: first.id }).where(isNull(schema.builds.bandId));
    await tx.update(schema.posts).set({ bandId: first.id }).where(isNull(schema.posts.bandId));
  });
}

/** Bands in the order they were added; archived ones only when asked. */
export async function listBands(includeArchived = false) {
  await ensureBands();
  const rows = await db.select().from(schema.bands).orderBy(asc(schema.bands.createdAt));
  return includeArchived ? rows : rows.filter((b) => !b.archivedAt);
}

export async function getBand(id: string) {
  return (await db.query.bands.findFirst({ where: eq(schema.bands.id, id) })) ?? null;
}

/** A band's own setting. */
export const getBandSetting = <T = string>(bandId: string, key: BandSettingKey) => getSetting<T>(bandKey(key, bandId));
export const setBandSetting = (bandId: string, key: BandSettingKey, value: unknown) => setSetting(bandKey(key, bandId), value);

/** The band a song belongs to. */
export async function bandOfSong(songId: string) {
  const [row] = await db.select({ bandId: schema.songs.bandId }).from(schema.songs).where(eq(schema.songs.id, songId));
  return row?.bandId ?? null;
}

/** The band a video belongs to (through its build). */
export async function bandOfVideo(videoId: string) {
  const [row] = await db
    .select({ bandId: schema.builds.bandId })
    .from(schema.videos)
    .innerJoin(schema.builds, eq(schema.videos.buildId, schema.builds.id))
    .where(eq(schema.videos.id, videoId));
  return row?.bandId ?? null;
}

/** What the browser can see of a band (the logo as a link, never a file path). */
export function bandJson(b: Band) {
  return {
    id: b.id,
    name: b.name,
    color: b.color,
    logo: b.logoPath ? `/api/bands/${b.id}/logo?v=${encodeURIComponent(b.logoPath)}` : null,
    postText: b.postText,
    setupDone: b.setupDone,
    archived: !!b.archivedAt,
  };
}
export type BandJson = ReturnType<typeof bandJson>;
