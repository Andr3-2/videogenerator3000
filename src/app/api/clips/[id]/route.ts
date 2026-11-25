import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { removeClipFiles } from "@/lib/clip-files";
import { clipJson, moodsOf } from "@/lib/clip-json";
import { resolveMoods, setClipMoods } from "@/lib/moods";
import { enqueueClip } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Clip not found." }, { status: 404 });

// One clip or source; a source comes with its clips.
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id) });
  if (!clip) return notFound();
  const kids = await db.select().from(schema.clips).where(eq(schema.clips.parentId, id)).orderBy(asc(schema.clips.cutStartMs));
  const moods = await moodsOf([id, ...kids.map((k) => k.id)]);
  return Response.json({ ...clipJson(clip, moods.get(id) ?? [], kids), clips: kids.map((k) => clipJson(k, moods.get(k.id) ?? [])) });
}

const Patch = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  // Sources: also give every clip in it these moods.
  applyToClips: z.boolean().optional(),
  moodIds: z.array(z.uuid()).max(50).optional(),
  moodNames: z.array(z.string().max(40)).max(20).optional(),
  fit: z.enum(["crop", "blur"]).optional(),
  cropX: z.number().min(0).max(1).optional(),
});

// Change a clip's moods, or its framing (which converts it again from the kept original).
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those clip settings aren't valid." }, { status: 400 });
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id) });
  if (!clip) return notFound();
  const p = parsed.data;

  if (p.name) await db.update(schema.clips).set({ name: p.name }).where(eq(schema.clips.id, id));
  if (p.moodIds || p.moodNames) {
    const moodIds = await resolveMoods({ ids: p.moodIds, names: p.moodNames });
    await setClipMoods(id, moodIds);
    if (p.applyToClips && clip.isSource) {
      const kids = await db.select({ id: schema.clips.id }).from(schema.clips).where(eq(schema.clips.parentId, id));
      for (const k of kids) await setClipMoods(k.id, moodIds);
    }
  }

  const fit = p.fit ?? clip.fit;
  const cropX = p.cropX ?? clip.cropX;
  if (clip.isSource && (p.fit || p.cropX !== undefined)) {
    // A source isn't converted itself; its framing is what new clips cut from it start with.
    await db.update(schema.clips).set({ fit, cropX }).where(eq(schema.clips.id, id));
  } else if (fit !== clip.fit || Math.abs(cropX - clip.cropX) > 0.001) {
    if (clip.status === "queued" || clip.status === "running") {
      return Response.json({ error: "Wait until this clip has finished processing." }, { status: 409 });
    }
    await db.update(schema.clips).set({ fit, cropX, status: "queued", progress: 0, error: null }).where(eq(schema.clips.id, id));
    await enqueueClip({ clipId: id });
  }
  return Response.json({ ok: true });
}

// Delete a clip and its files (a source: with all its clips). Videos already rendered keep them (they're baked into their MP4).
// A source with ?clips=keep: only the source goes; its clips stay in the library on their own.
export async function DELETE(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, id) });
  if (!clip) return notFound();
  const kids = await db.select().from(schema.clips).where(eq(schema.clips.parentId, id));
  if (clip.status === "running" || kids.some((k) => k.status === "running" || k.status === "queued"))
    return Response.json({ error: "Wait until processing has finished." }, { status: 409 });
  const keep = new URL(request.url).searchParams.get("clips") === "keep";
  if (keep && kids.length) await db.update(schema.clips).set({ parentId: null }).where(eq(schema.clips.parentId, id));
  await db.delete(schema.clips).where(eq(schema.clips.id, id)); // without keep, its clips go with it
  if (!keep) for (const k of kids) await removeClipFiles(k);
  await removeClipFiles(clip);
  return new Response(null, { status: 204 });
}
