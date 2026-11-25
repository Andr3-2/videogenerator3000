import { getSetting } from "@/lib/settings";
import { youtubeId, youtubeLookup } from "@/lib/youtube";

// Look up a pasted YouTube link: ?url=
export async function GET(request: Request) {
  const id = youtubeId(new URL(request.url).searchParams.get("url") ?? "");
  if (!id) return Response.json({ error: "That isn't a YouTube link." }, { status: 400 });
  try {
    const video = await youtubeLookup(await getSetting("stock.youtubeKey"), id);
    if (!video) return Response.json({ error: "That video wasn't found, or it's private." }, { status: 404 });
    return Response.json(video);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't look up the video." }, { status: 502 });
  }
}
