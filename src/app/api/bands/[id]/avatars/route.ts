import type { BufferChannel } from "@/lib/buffer";
import { getBand, getBandSetting } from "@/lib/bands";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// The pictures of the band's Instagram, TikTok and YouTube channels as Buffer reports them, to pick a logo from.
// From the channels saved when the band's Buffer key was tested (Settings → Buffer → Refresh updates them).
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const band = isUuid(id) ? await getBand(id) : null;
  if (!band) return Response.json({ error: "Band not found." }, { status: 404 });
  const channels = ((await getBandSetting<{ channels: BufferChannel[] }[]>(band.id, "buffer.channels")) ?? []).flatMap((o) => o.channels);
  return Response.json(channels.filter((c) => c.avatar).map((c) => ({ service: c.service, name: c.displayName || c.name, avatar: c.avatar })));
}
