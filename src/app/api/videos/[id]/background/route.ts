import { access } from "node:fs/promises";
import { backgroundFile } from "@/lib/lyric-video-files";
import { streamFile } from "@/lib/stream-file";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// A lyric video's vertical background while it renders (worker/render.ts makes it, then deletes it). The renderer
// fetches it from another origin.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const file = backgroundFile(id);
  try {
    await access(file);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  return streamFile(request, file, "video/mp4", { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
}
