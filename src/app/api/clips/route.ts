import path from "node:path";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { clipJson, moodsOf } from "@/lib/clip-json";
import { addClipMoods, resolveMoods } from "@/lib/moods";
import { isUuid } from "@/lib/utils";
import { enqueueClip } from "@/lib/queue";
import { dirs, ensureDir } from "@/lib/storage";

const VIDEO_EXT = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);
const MAX_BYTES = 1024 * 1024 * 1024; // 1 GB per file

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

// Upload your own clips: multipart "files" (one or more), plus optional "moodIds" / "moodNames" (repeatable).
export async function POST(request: Request) {
  const form = await request.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return Response.json({ error: "Choose one or more video files." }, { status: 400 });
  const bad = files.find((f) => !VIDEO_EXT.has(path.extname(f.name).toLowerCase()));
  if (bad) return Response.json({ error: `"${bad.name}" isn't a video file this app can read (MP4, MOV, M4V, WebM, MKV or AVI).` }, { status: 400 });
  const big = files.find((f) => f.size > MAX_BYTES);
  if (big) return Response.json({ error: `"${big.name}" is larger than 1 GB.` }, { status: 400 });

  const moodIds = await resolveMoods({
    ids: form.getAll("moodIds").map(String),
    names: form.getAll("moodNames").map(String),
  });
  const originals = await ensureDir(path.join(dirs.clips, "originals"));
  const created: string[] = [];
  for (const file of files) {
    const id = randomUUID();
    const ext = path.extname(file.name).toLowerCase();
    await writeFile(path.join(originals, `${id}${ext}`), Buffer.from(await file.arrayBuffer()));
    // An imported video is a source: a page keeping the whole video, where clips are cut from it.
    await db.insert(schema.clips).values({
      id,
      source: "upload",
      sourceId: id,
      name: file.name,
      isSource: true,
      originalPath: path.join("clips", "originals", `${id}${ext}`),
      status: "queued",
    });
    await addClipMoods(id, moodIds);
    await enqueueClip({ clipId: id });
    created.push(id);
  }
  return Response.json({ ids: created }, { status: 201 });
}

