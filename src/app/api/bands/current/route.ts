import { z } from "zod";
import { listBands } from "@/lib/bands";
import { bandCookie } from "@/lib/current-band";

const Pick = z.object({ id: z.uuid() });

// Switch to another band: remembered in a cookie, so the server lists that band's songs, posts and numbers.
export async function POST(request: Request) {
  const parsed = Pick.safeParse(await request.json().catch(() => null));
  const band = parsed.success ? (await listBands()).find((b) => b.id === parsed.data.id) : undefined;
  if (!band) return Response.json({ error: "That band doesn't exist or is archived." }, { status: 404 });
  const res = Response.json({ id: band.id });
  res.headers.append("Set-Cookie", bandCookie(band.id));
  return res;
}
