import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { removeClipFiles } from "@/lib/clip-files";
import { clipJson, moodsOf } from "@/lib/clip-json";
import { CLIP_MAX_MS, CLIP_MIN_MS, MAX_ZOOM, trimOf } from "@/lib/clip-framing";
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
  cropY: z.number().min(0).max(1).optional(),
  zoom: z.number().min(1).max(MAX_ZOOM).optional(),
  // Trim: the part of the original this clip uses.
  cutStartMs: z.number().int().min(0).optional(),
  cutEndMs: z.number().int().positive().optional(),
});

// Change a clip's moods, or its framing or trim (both convert it again from the kept original).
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

  const framing = { fit: p.fit ?? clip.fit, cropX: p.cropX ?? clip.cropX, cropY: p.cropY ?? clip.cropY, zoom: p.zoom ?? clip.zoom };
  const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
  const reframed = framing.fit !== clip.fit || !near(framing.cropX, clip.cropX) || !near(framing.cropY, clip.cropY) || !near(framing.zoom, clip.zoom);

  // Trim: checked against the original's length; a clip is 0.5 to 60 s.
  let trim: { cutStartMs: number; cutEndMs: number } | null = null;
  if (p.cutStartMs !== undefined || p.cutEndMs !== undefined) {
    if (clip.isSource) return Response.json({ error: "A source can't be trimmed: cut it into clips instead." }, { status: 400 });
    const now = trimOf(clip);
    const start = p.cutStartMs ?? now.start;
    const end = Math.min(p.cutEndMs ?? now.end, clip.originalDurationMs ?? Infinity);
    if (end - start < CLIP_MIN_MS) return Response.json({ error: "Keep at least half a second." }, { status: 400 });
    if (end - start > CLIP_MAX_MS) return Response.json({ error: "A clip can be at most 60 seconds." }, { status: 400 });
    if (start !== now.start || end !== now.end) trim = { cutStartMs: start, cutEndMs: end };
  }

  if (clip.isSource && reframed) {
    // A source isn't converted itself; its framing is what new clips cut from it start with.
    await db.update(schema.clips).set(framing).where(eq(schema.clips.id, id));
  } else if (reframed || trim) {
    if (clip.status === "queued" || clip.status === "running") {
      return Response.json({ error: "Wait until this clip has finished processing." }, { status: 409 });
    }
    if (!clip.originalPath) return Response.json({ error: "This clip's original isn't kept, so it can't be changed." }, { status: 409 });
    await db
      .update(schema.clips)
      .set({ ...framing, ...(trim ?? {}), ...(trim ? { name: renamedForTrim(clip.name, trim) } : {}), status: "queued", progress: 0, error: null })
      .where(eq(schema.clips.id, id));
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

const PART = /\((\d+):(\d{2})–(\d+):(\d{2})\)$/;

/** Clips cut from a longer video are named after their part, e.g. "long.mp4 (0:24–0:34)": keep that in step with a trim. */
function renamedForTrim(name: string | null, trim: { cutStartMs: number; cutEndMs: number }) {
  if (!name || !PART.test(name)) return name;
  const t = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
  return name.replace(PART, `(${t(trim.cutStartMs)}–${t(trim.cutEndMs)})`);
}
