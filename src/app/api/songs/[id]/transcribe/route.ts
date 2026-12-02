import { startSongJob } from "@/lib/song-jobs";

type Ctx = { params: Promise<{ id: string }> };

// Auto-transcribe: the analyzer fills the lyrics text box for the artist to review.
export async function POST(_req: Request, ctx: Ctx) {
  return startSongJob((await ctx.params).id, "transcribe");
}
