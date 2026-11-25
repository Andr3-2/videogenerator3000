import { and, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

/** Remove the posts of these videos that haven't gone out yet (scheduled or failed). Sent posts stay, with their numbers. */
export async function cancelUnsentPosts(videoIds: string[]) {
  if (!videoIds.length) return 0;
  const gone = await db
    .delete(schema.posts)
    .where(and(inArray(schema.posts.videoId, videoIds), inArray(schema.posts.status, ["scheduled", "failed"])))
    .returning({ id: schema.posts.id });
  return gone.length;
}
