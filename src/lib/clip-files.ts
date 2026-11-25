import { rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { DATA_DIR, dirs } from "@/lib/storage";

export const clipFile = (id: string, kind: "video" | "thumb" | "frame") =>
  path.join(dirs.clips, kind === "video" ? `${id}.mp4` : kind === "thumb" ? `${id}.jpg` : `${id}.orig.jpg`);

/**
 * Remove everything a deleted clip has on disk: the processed file, thumbnails, and the original
 * unless another clip was cut from it. Call after the clip's row is gone.
 */
export async function removeClipFiles(clip: { id: string; originalPath: string | null }) {
  const files = [clipFile(clip.id, "video"), clipFile(clip.id, "thumb"), clipFile(clip.id, "frame")];
  if (clip.originalPath) {
    const shared = await db.query.clips.findFirst({ where: eq(schema.clips.originalPath, clip.originalPath), columns: { id: true } });
    if (!shared) files.push(path.join(DATA_DIR, clip.originalPath));
  }
  await Promise.all(files.map((f) => rm(f, { force: true })));
}
