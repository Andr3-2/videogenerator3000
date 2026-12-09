import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseBulkChange } from "@/lib/bulk-posts";
import { CAPTION_LIMITS, PLATFORM_NAME } from "@/lib/posting";

// Change many posts at once from the Posts page: give each a new time (at least a minute from now), give them one
// caption (and YouTube title), or remove them.
// Only posts that haven't gone to Buffer (scheduled or failed) change; the rest are skipped and counted.

const EDITABLE = ["scheduled", "failed"] as const;

export async function POST(request: Request) {
  const parsed = parseBulkChange(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const body = parsed.body;
  const ids = body.action === "move" ? body.items.map((i) => i.id) : body.ids;
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: schema.posts.id, platform: schema.posts.platform })
      .from(schema.posts)
      .where(and(inArray(schema.posts.id, ids), inArray(schema.posts.status, [...EDITABLE])))
      .for("update");
    const ok = new Set(rows.map((r) => r.id));
    if (body.action === "text") {
      const text = body.text;
      const tooLong = text === undefined ? [] : [...new Set(rows.map((r) => r.platform))].filter((p) => text.length > CAPTION_LIMITS[p]);
      if (tooLong.length) {
        return { error: `${tooLong.map((p) => PLATFORM_NAME[p]).join(" and ")} take at most ${CAPTION_LIMITS[tooLong[0]]} characters.` };
      }
      if (text !== undefined && ok.size) await tx.update(schema.posts).set({ text }).where(inArray(schema.posts.id, [...ok]));
      const youtube = rows.filter((r) => r.platform === "youtube").map((r) => r.id);
      if (body.title !== undefined && youtube.length) await tx.update(schema.posts).set({ title: body.title }).where(inArray(schema.posts.id, youtube));
    } else if (body.action === "remove") {
      if (ok.size) await tx.delete(schema.posts).where(inArray(schema.posts.id, [...ok]));
    } else {
      for (const item of body.items) {
        if (!ok.has(item.id)) continue;
        await tx
          .update(schema.posts)
          .set({ scheduledAt: new Date(item.scheduledAt), status: "scheduled", error: null, bufferPostId: null, tries: 0, retryAfter: null })
          .where(and(eq(schema.posts.id, item.id), inArray(schema.posts.status, [...EDITABLE])));
      }
    }
    return { changed: ok.size, skipped: new Set(ids).size - ok.size };
  });
  if ("error" in result) return Response.json({ error: result.error }, { status: 400 });
  return Response.json(result);
}
