import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { removeDownloadLeftovers } from "@/lib/clip-files";
import { stoppedMessage } from "@/lib/download-control";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Stop a download (throwing away what it has) or a conversion. The clip stays, failed, with Try again (which starts over).
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Clip not found." }, { status: 404 });
  const [row] = await db
    .update(schema.clips)
    .set({ status: "failed", progress: 0, error: sql`case when ${schema.clips.originalPath} is null then ${stoppedMessage(false)} else ${stoppedMessage(true)} end` })
    .where(and(eq(schema.clips.id, id), inArray(schema.clips.status, ["queued", "running", "paused"])))
    .returning({ id: schema.clips.id });
  if (!row) return Response.json({ error: "This download isn't running." }, { status: 409 });
  // A running download is stopped by the worker, which removes its files too; a paused one has nothing running.
  await removeDownloadLeftovers(id);
  return Response.json({ ok: true });
}
