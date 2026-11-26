import { z } from "zod";
import { db, schema } from "@/db";
import { BAND_COLORS, bandJson, listBands } from "@/lib/bands";
import { bandCookie, currentBand } from "@/lib/current-band";

// Bands (.claude/docs/06-bands.md). GET: every band (archived ones too, for Settings) and the current one.
export async function GET() {
  const [current, all] = await Promise.all([currentBand(), listBands(true)]);
  return Response.json({ current: current.id, bands: all.map(bandJson) });
}

const Create = z.object({
  name: z.string().trim().min(1).max(60),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});

// Add a band and switch to it (the setup guide then walks through its Buffer account and first song).
export async function POST(request: Request) {
  const parsed = Create.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the band a name." }, { status: 400 });
  const count = (await listBands(true)).length;
  const [band] = await db
    .insert(schema.bands)
    .values({ name: parsed.data.name, color: parsed.data.color ?? BAND_COLORS[count % BAND_COLORS.length] })
    .returning();
  const res = Response.json(bandJson(band), { status: 201 });
  res.headers.append("Set-Cookie", bandCookie(band.id));
  return res;
}
