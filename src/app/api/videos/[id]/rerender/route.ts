import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { enqueueRender } from "@/lib/queue";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Try a failed render again.
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Video not found." }, { status: 404 });
  const video = await db.query.videos.findFirst({ where: eq(schema.videos.id, id) });
  if (!video) return Response.json({ error: "Video not found." }, { status: 404 });
  const build = await db.query.builds.findFirst({ where: eq(schema.builds.id, video.buildId) });
  if (!build?.songId) return Response.json({ error: "The song was deleted, so this video can't be rendered again." }, { status: 409 });
  if (video.status === "running" || video.status === "queued") {
    return Response.json({ error: "This video is already rendering." }, { status: 409 });
  }
  await db.update(schema.videos).set({ status: "queued", progress: 0, error: null }).where(eq(schema.videos.id, id));
  await enqueueRender({ videoId: id });
  return Response.json({ ok: true });
}
