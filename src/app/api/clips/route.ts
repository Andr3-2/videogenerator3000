import path from "node:path";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { clipJson, moodsOf } from "@/lib/clip-json";
import { addClipMoods, resolveMoods } from "@/lib/moods";
import { isUuid } from "@/lib/utils";
import { enqueueClip } from "@/lib/queue";
import { DISK_FULL_MESSAGE, looksLikeDiskFull } from "@/lib/disk-space";
import { saveStream } from "@/lib/save-stream";
import { dirs, ensureDir } from "@/lib/storage";
import { uploadProblem } from "@/lib/video-upload";


// The library: clips and sources (not the clips inside sources), newest first. A source's moods are its clips'
// moods. ?mood=<id> (repeatable) keeps items with any of them; ?untagged=1 keeps items with no mood yet;
// ?parent=<id> lists the clips cut from that source instead.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const moodFilter = params.getAll("mood");
  const untagged = params.get("untagged") === "1";
  const parent = params.get("parent");
  const rows = await db
    .select()
    .from(schema.clips)
    .where(parent && isUuid(parent) ? eq(schema.clips.parentId, parent) : isNull(schema.clips.parentId))
    .orderBy(parent ? asc(schema.clips.cutStartMs) : desc(schema.clips.createdAt));
  const sourceIds = rows.filter((r) => r.isSource || r.pendingCut).map((r) => r.id);
  const children = sourceIds.length ? await db.select().from(schema.clips).where(inArray(schema.clips.parentId, sourceIds)) : [];
  const moods = await moodsOf([...rows.map((r) => r.id), ...children.map((c) => c.id)]);
  const list = rows
    .map((r) => {
      const kids = children.filter((c) => c.parentId === r.id);
      const moodIds = r.isSource ? [...new Set([...(moods.get(r.id) ?? []), ...kids.flatMap((k) => moods.get(k.id) ?? [])])] : (moods.get(r.id) ?? []);
      return clipJson(r, moodIds, kids);
    })
    .filter((c) => (untagged ? c.moodIds.length === 0 : true))
    .filter((c) => (moodFilter.length ? c.moodIds.some((m) => moodFilter.includes(m)) : true));
  return Response.json(list);
}

// Upload a video as a source: the file itself is the request body, saved to disk as it arrives (never held in
// memory, so there's no size limit beyond the free disk space). ?name=<file name>, plus optional ?moodIds= / ?moodNames= (repeatable). One file per request: the
// upload dialog sends them one after another.
export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = (params.get("name") ?? "").trim();
  if (!name || !request.body) return Response.json({ error: "Choose one or more video files." }, { status: 400 });
  const declared = request.headers.get("content-length");
  const problem = uploadProblem(name, declared === null ? 1 : Number(declared)); // without one, the size is known once saved
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const id = randomUUID();
  const ext = path.extname(name).toLowerCase();
  const originals = await ensureDir(path.join(dirs.clips, "originals"));
  try {
    const file = path.join(originals, `${id}${ext}`);
    if ((await saveStream(request.body, file)) === 0) {
      await rm(file, { force: true });
      return Response.json({ error: uploadProblem(name, 0) }, { status: 400 });
    }
  } catch (err) {
    if (looksLikeDiskFull(err)) return Response.json({ error: DISK_FULL_MESSAGE.replace(", then press Try again", ", then upload it again") }, { status: 507 });
    return Response.json({ error: "The upload was interrupted." }, { status: 400 });
  }

  const moodIds = await resolveMoods({ ids: params.getAll("moodIds"), names: params.getAll("moodNames") });
  // An imported video is a source: a page keeping the whole video, where clips are cut from it.
  await db.insert(schema.clips).values({
    id,
    source: "upload",
    sourceId: id,
    name,
    isSource: true,
    originalPath: path.join("clips", "originals", `${id}${ext}`),
    status: "queued",
  });
  await addClipMoods(id, moodIds);
  await enqueueClip({ clipId: id });
  return Response.json({ ids: [id] }, { status: 201 });
}
