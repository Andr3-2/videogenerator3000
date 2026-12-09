import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { isUuid } from "@/lib/utils";
import { videoRows } from "@/lib/video-rows";

type Ctx = { params: Promise<{ id: string }> };

// The song's videos, newest first, with their build (videos of one batch share a buildId).
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json([], { status: 404 });
  return Response.json(await videoRows(eq(schema.builds.songId, id)));
}
