import { z } from "zod";
import { BufferKeyError, BufferRateLimit, fetchChannels, type BufferChannel } from "@/lib/buffer";
import { EVERY_DAYS, POST_PLATFORMS, withPostingDefaults, type PostingDefaults } from "@/lib/posting";
import { getSetting, maskKey, setSetting } from "@/lib/settings";

type Saved = { organizationId: string; channels: BufferChannel[] }[];

async function state() {
  const [key, channels, defaults] = await Promise.all([
    getSetting("buffer.key"),
    getSetting<Saved>("buffer.channels"),
    getSetting<Partial<PostingDefaults>>("posting.defaults"),
  ]);
  return { key: maskKey(key), channels: (channels ?? []).flatMap((o) => o.channels), defaults: withPostingDefaults(defaults) };
}

// The Buffer key (masked), the Instagram / YouTube / TikTok channels it found, and the posting defaults.
export async function GET() {
  return Response.json(await state());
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
  const refresh = parsed.data.key === "refresh";
  const key = refresh ? await getSetting("buffer.key") : parsed.data.key;
  if (!key) {
    await Promise.all([setSetting("buffer.key", null), setSetting("buffer.channels", null)]);
    return Response.json(await state());
  }
  try {
    const orgs = await fetchChannels(key);
    const channels = orgs.flatMap((o) => o.channels);
    const defaults = assignChannels(withPostingDefaults(await getSetting("posting.defaults")), channels);
    await Promise.all([setSetting("buffer.key", key), setSetting("buffer.channels", orgs), setSetting("posting.defaults", defaults)]);
    return Response.json(await state());
  } catch (e) {
    const status = e instanceof BufferKeyError ? 400 : e instanceof BufferRateLimit ? 429 : 502;
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't reach Buffer." }, { status });
  }
}

const Defaults = z.object({
  platform: z.enum(["instagram", "youtube", "tiktok"]),
  channelId: z.string().nullable().optional(),
  on: z.boolean().optional(),
  everyDays: z.number().int().refine((n) => (EVERY_DAYS as readonly number[]).includes(n)).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});

// Change one platform's defaults: its channel, on by default, rhythm and time.
export async function PATCH(request: Request) {
  const parsed = Defaults.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those defaults aren't valid." }, { status: 400 });
  const { platform, ...change } = parsed.data;
  const defaults = withPostingDefaults(await getSetting("posting.defaults"));
  defaults[platform] = { ...defaults[platform], ...change } as PostingDefaults[typeof platform];
  await setSetting("posting.defaults", defaults);
  return Response.json(await state());
}
