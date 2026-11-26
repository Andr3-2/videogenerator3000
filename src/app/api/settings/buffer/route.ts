import { z } from "zod";
import { BufferKeyError, BufferRateLimit, fetchChannels, type BufferChannel } from "@/lib/buffer";
import { EVERY_DAYS, POST_PLATFORMS, withPostingDefaults, type PostingDefaults } from "@/lib/posting";
import { bandOfVideo, getBand, getBandSetting, setBandSetting } from "@/lib/bands";
import { currentBand } from "@/lib/current-band";
import { maskKey } from "@/lib/settings";

type Saved = { organizationId: string; channels: BufferChannel[] }[];

// Every band has its own Buffer account (.claude/docs/06-bands.md): this is the current band's, except GET ?video=,
// which answers for that video's band (the post dialog posts a video with its own band's channels).

async function state(bandId: string) {
  const [band, key, channels, defaults] = await Promise.all([
    getBand(bandId),
    getBandSetting(bandId, "buffer.key"),
    getBandSetting<Saved>(bandId, "buffer.channels"),
    getBandSetting<Partial<PostingDefaults>>(bandId, "posting.defaults"),
  ]);
  return {
    band: band && { id: band.id, name: band.name, postText: band.postText },
    key: maskKey(key),
    channels: (channels ?? []).flatMap((o) => o.channels),
    defaults: withPostingDefaults(defaults),
  };
}

// The band's Buffer key (masked), the Instagram / YouTube / TikTok channels it found, and its posting defaults.
export async function GET(request: Request) {
  const video = new URL(request.url).searchParams.get("video");
  const bandId = (video && /^[0-9a-f-]{36}$/.test(video) ? await bandOfVideo(video) : null) ?? (await currentBand()).id;
  return Response.json(await state(bandId));
}

/** Pick each platform's channel when there's exactly one, keeping a choice that still exists. */
function assignChannels(defaults: PostingDefaults, channels: BufferChannel[]): PostingDefaults {
  const next = structuredClone(defaults);
  for (const p of POST_PLATFORMS) {
    const mine = channels.filter((c) => c.service === p && !c.isDisconnected);
    if (!mine.some((c) => c.id === next[p].channelId)) next[p].channelId = mine.length === 1 ? mine[0].id : (mine[0]?.id ?? null);
  }
  return next;
}

const Put = z.object({ key: z.string().trim().max(400) });

// Save a key: it's tested (and its channels fetched) first. An empty key removes it. { key: "refresh" } re-reads the
// channels with the saved key.
export async function PUT(request: Request) {
  const parsed = Put.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That key isn't valid." }, { status: 400 });
  const band = await currentBand();
  const refresh = parsed.data.key === "refresh";
  const key = refresh ? await getBandSetting(band.id, "buffer.key") : parsed.data.key;
  if (!key) {
    await Promise.all([setBandSetting(band.id, "buffer.key", null), setBandSetting(band.id, "buffer.channels", null)]);
    return Response.json(await state(band.id));
  }
  try {
    const orgs = await fetchChannels(key);
    const channels = orgs.flatMap((o) => o.channels);
    const defaults = assignChannels(withPostingDefaults(await getBandSetting(band.id, "posting.defaults")), channels);
    await Promise.all([
      setBandSetting(band.id, "buffer.key", key),
      setBandSetting(band.id, "buffer.channels", orgs),
      setBandSetting(band.id, "posting.defaults", defaults),
    ]);
    return Response.json(await state(band.id));
  } catch (e) {
    const status = e instanceof BufferKeyError ? 400 : e instanceof BufferRateLimit ? 429 : 502;
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't reach Buffer." }, { status });
  }
}

const Defaults = z.object({
  platform: z.enum(["instagram", "youtube", "tiktok"]),
  channelId: z.string().nullable().optional(),
  on: z.boolean().optional(),
  everyDays: z
    .number()
    .int()
    .refine((n) => (EVERY_DAYS as readonly number[]).includes(n))
    .optional(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});

// Change one platform's defaults: its channel, on by default, rhythm and time.
export async function PATCH(request: Request) {
  const parsed = Defaults.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those defaults aren't valid." }, { status: 400 });
  const { platform, ...change } = parsed.data;
  const band = await currentBand();
  const defaults = withPostingDefaults(await getBandSetting(band.id, "posting.defaults"));
  defaults[platform] = { ...defaults[platform], ...change } as PostingDefaults[typeof platform];
  await setBandSetting(band.id, "posting.defaults", defaults);
  return Response.json(await state(band.id));
}
