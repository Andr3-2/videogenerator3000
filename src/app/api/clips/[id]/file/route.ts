import { access } from "node:fs/promises";
import { clipFile } from "@/lib/clip-files";
import { streamFile } from "@/lib/stream-file";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// The clip's processed 1080 x 1920 video. The renderer fetches it from another origin.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const file = clipFile(id, "video");
  try {
    await access(file);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  return streamFile(request, file, "video/mp4", { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
}
