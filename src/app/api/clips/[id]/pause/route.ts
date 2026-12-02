import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Pause a download: the worker stops yt-dlp within a second and keeps what it has; POST …/retry carries on.
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Clip not found." }, { status: 404 });
  const [row] = await db
    .update(schema.clips)
    .set({ status: "paused" })
    .where(and(eq(schema.clips.id, id), inArray(schema.clips.status, ["queued", "running"])))
    .returning({ id: schema.clips.id });
  if (!row) return Response.json({ error: "This download isn't running." }, { status: 409 });
  return Response.json({ ok: true });
}
