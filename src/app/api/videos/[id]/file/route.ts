import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { safeDataPath } from "@/lib/storage";
import { streamFile } from "@/lib/stream-file";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// The rendered MP4. Add ?download=1 to save it with a readable name.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const video = await db.query.videos.findFirst({ where: eq(schema.videos.id, id) });
  if (!video?.filePath) return new Response("Not found", { status: 404 });
  const extra: Record<string, string> = {};
  if (new URL(request.url).searchParams.has("download")) {
    const build = await db.query.builds.findFirst({ where: eq(schema.builds.id, video.buildId) });
    const song = build?.songId ? await db.query.songs.findFirst({ where: eq(schema.songs.id, build.songId) }) : null;
    const base = (song?.title ?? build?.songTitle ?? "video").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "video";
    extra["Content-Disposition"] = `attachment; filename="${base}-${id.slice(0, 8)}.mp4"`;
  }
  return streamFile(request, safeDataPath(video.filePath), "video/mp4", extra);
}
