import { and, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { currentBand } from "@/lib/current-band";
import { bandPosts, setBandPosts } from "@/lib/posting-mode";

// Whether the current band posts its videos or only makes them (src/lib/posting-mode.ts), and how many of its posts
// are still to go out (they do even with posting turned off).
async function state(bandId: string) {
  const [[waiting], enabled] = await Promise.all([
    db
      .select({ n: count() })
      .from(schema.posts)
      .where(and(eq(schema.posts.bandId, bandId), inArray(schema.posts.status, ["scheduled", "sending"]))),
    bandPosts(bandId),
  ]);
  return { enabled, waiting: waiting.n };
}

export async function GET() {
  return Response.json(await state((await currentBand()).id));
}

const Put = z.object({ enabled: z.boolean() });

export async function PUT(request: Request) {
  const parsed = Put.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Say whether to post: { enabled: true | false }." }, { status: 400 });
  const band = await currentBand();
  await setBandPosts(band.id, parsed.data.enabled);
  return Response.json(await state(band.id));
}
