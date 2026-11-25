import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { safeDataPath } from "@/lib/storage";
import { isUuid } from "@/lib/utils";
import { zipStream } from "@/lib/zip";

type Ctx = { params: Promise<{ id: string }> };

// A ZIP of a batch's finished videos: ?favourites=1 for only the starred ones.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const build = await db.query.builds.findFirst({ where: eq(schema.builds.id, id) });
  if (!build) return new Response("Not found", { status: 404 });
  const onlyFavourites = new URL(request.url).searchParams.get("favourites") === "1";
  const videos = (await db.select().from(schema.videos).where(eq(schema.videos.buildId, id)).orderBy(asc(schema.videos.index))).filter(
    (v) => v.filePath && (!onlyFavourites || v.isFavourite),
  );
  if (!videos.length) return new Response(onlyFavourites ? "No starred videos are ready yet." : "No videos are ready yet.", { status: 404 });
  const song = build.songId ? await db.query.songs.findFirst({ where: eq(schema.songs.id, build.songId), columns: { title: true } }) : null;
  const base = (song?.title ?? build.songTitle ?? "batch").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "batch";
  const files = videos.map((v) => ({ name: `${base}-${String(v.index).padStart(2, "0")}.mp4`, path: safeDataPath(v.filePath!) }));
  return new Response(zipStream(files), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${base}${onlyFavourites ? "-favourites" : ""}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
