import { songAttachments } from "@/lib/song-attachments";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// Counts of the song's videos and posts, for the delete confirmation.
export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  return Response.json(await songAttachments(id));
}
