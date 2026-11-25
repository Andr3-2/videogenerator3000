import { access } from "node:fs/promises";
import { clipFile } from "@/lib/clip-files";
import { streamFile } from "@/lib/stream-file";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

// The clip's original frame, for the framing editor. The renderer fetches it from another origin.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const file = clipFile(id, "frame");
  try {
    await access(file);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  return streamFile(request, file, "image/jpeg", { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
}
