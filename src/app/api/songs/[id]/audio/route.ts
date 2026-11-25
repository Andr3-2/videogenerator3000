import { isUuid } from "@/lib/utils";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { safeDataPath } from "@/lib/storage";
import { streamFile } from "@/lib/stream-file";

type Ctx = { params: Promise<{ id: string }> };

const TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
};

// Streams the song file, with Range support so the player can seek.
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Song not found." }, { status: 404 });
  const song = await db.query.songs.findFirst({ where: eq(schema.songs.id, id) });
  if (!song) return new Response("Not found", { status: 404 });
  const file = safeDataPath(song.audioPath);
  const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  return streamFile(request, file, type, { "Access-Control-Allow-Origin": "*" });
}
