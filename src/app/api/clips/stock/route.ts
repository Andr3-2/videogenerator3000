import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { addClipMoods, resolveMoods } from "@/lib/moods";
import { enqueueClip } from "@/lib/queue";
import { CLIP_MAX_MS } from "@/lib/clip-framing";
import { MAX_SOURCE_MS } from "@/lib/cut-pieces";
import { isAllowedDownload } from "@/lib/stock";
import { watchUrl, youtubeId } from "@/lib/youtube";

const Body = z.object({
  source: z.enum(["pexels", "pixabay", "youtube"]),
  id: z.string().min(1).max(40),
  pageUrl: z.url(),
  author: z.string().max(200),
  authorUrl: z.string().max(500),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  downloadUrl: z.url(),
  tags: z.string().max(300).default(""),
  moodIds: z.array(z.uuid()).max(50).default([]),
  moodNames: z.array(z.string().max(40)).max(20).default([]),
  fit: z.enum(["crop", "blur"]).default("crop"),
  cropX: z.number().min(0).max(1).default(0.5),
  cropY: z.number().min(0).max(1).default(0.5),
  zoom: z.number().min(1).max(3).default(1),
  // YouTube only: which stretch of the video to keep.
  startMs: z.number().int().min(0).default(0),
  endMs: z.number().int().positive().optional(),
  licence: z.enum(["cc", "standard", "unknown"]).optional(),
  // Cut the downloaded part into clips of this length (it then becomes a source). Without it: one clip, at most 60 s.
  pieceMs: z.union([z.literal(5000), z.literal(10000), z.literal(15000)]).optional(),
});

// "Tag to keep": add a stock clip to the library with its moods. The worker downloads and converts it.
// Tagging a clip that's already in the library just adds the moods. A YouTube video can give several clips
// (different stretches); the same video and start counts as the same clip.
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That stock clip isn't valid." }, { status: 400 });
  const b = parsed.data;
  const youtube = b.source === "youtube";
  if (youtube) {
    if (youtubeId(b.id) !== b.id) return Response.json({ error: "That isn't a YouTube video id." }, { status: 400 });
    const endMs = b.endMs ?? b.startMs + 30_000;
    const max = b.pieceMs ? MAX_SOURCE_MS : CLIP_MAX_MS;
    if (endMs - b.startMs < (b.pieceMs ? 3000 : 1000) || endMs - b.startMs > max)
      return Response.json({ error: b.pieceMs ? "Choose a part between 3 seconds and 15 minutes long." : "Choose a stretch between 1 and 60 seconds long." }, { status: 400 });
    b.endMs = endMs;
    b.downloadUrl = watchUrl(b.id); // never trust a link from the browser
  } else if (!isAllowedDownload(b.downloadUrl)) return Response.json({ error: "That file isn't from Pexels or Pixabay." }, { status: 400 });
  const sourceId = youtube ? `${b.id}@${b.startMs}` : b.id;
  const moodIds = await resolveMoods({ ids: b.moodIds, names: b.moodNames });
  if (!moodIds.length) return Response.json({ error: "Give the clip at least one mood." }, { status: 400 });

  const existing = await db.query.clips.findFirst({ where: and(eq(schema.clips.source, b.source), eq(schema.clips.sourceId, sourceId)) });
  if (existing) {
    await addClipMoods(existing.id, moodIds);
    return Response.json({ id: existing.id, alreadyInLibrary: true });
  }
  const [clip] = await db
    .insert(schema.clips)
    .values({
      source: b.source,
      sourceId,
      sourceUrl: b.pageUrl,
      downloadUrl: b.downloadUrl,
      author: b.author,
      authorUrl: b.authorUrl,
      name: b.tags || `${b.source} ${b.id}`,
      originalWidth: null, // filled in from the real file
      fit: b.fit,
      cropX: b.cropX,
      cropY: b.cropY,
      zoom: b.zoom,
      sourceStartMs: youtube ? b.startMs : null,
      sourceEndMs: youtube ? b.endMs : null,
      // Cutting into clips: the clip becomes a source once downloaded, and the worker cuts it.
      isSource: Boolean(youtube && b.pieceMs),
      pendingCut: youtube && b.pieceMs ? { startMs: 0, endMs: b.endMs! - b.startMs, pieceMs: b.pieceMs } : null,
      licence: youtube ? ({ cc: "creativeCommon", standard: "youtube", unknown: null } as const)[b.licence ?? "unknown"] : null,
      status: "queued",
    })
    .returning();
  await addClipMoods(clip.id, moodIds);
  await enqueueClip({ clipId: clip.id });
  return Response.json({ id: clip.id }, { status: 201 });
}
