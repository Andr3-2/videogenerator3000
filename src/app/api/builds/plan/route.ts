import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { cutPoints, planCuts } from "@/lib/cut-plan";
import { clipsWithMoods } from "@/lib/moods";

const Body = z.object({
  songId: z.uuid(),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(1),
  moodIds: z.array(z.uuid()).max(50),
  pacing: z.enum(["steady", "smart", "energy"]).default("smart"),
});

// Plan the cuts for a part and moods: the preview shows exactly this plan, and the build renders it.
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.endMs <= parsed.data.startMs) return Response.json({ error: "That part isn't valid." }, { status: 400 });
  const { songId, startMs, endMs, moodIds, pacing } = parsed.data;
  const beats = await db.query.songBeats.findFirst({ where: eq(schema.songBeats.songId, songId) });
  const durationMs = endMs - startMs;
  const downbeats = (beats?.downbeatsMs ?? []).map((d) => d - startMs).filter((d) => d >= 0 && d <= durationMs);
  const pool = await clipsWithMoods(moodIds);
  const cuts = planCuts(durationMs, downbeats, pool, Math.random, { pacing });
  return Response.json({
    cuts,
    poolSize: pool.length,
    shots: cutPoints(durationMs, downbeats, pacing).length + 1,
    onBeat: downbeats.length >= 2,
  });
}
