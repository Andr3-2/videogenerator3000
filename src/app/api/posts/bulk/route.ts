import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseBulkChange } from "@/lib/bulk-posts";

// Change many posts at once from the Posts page: give each a new time (at least a minute from now), or remove them.
// Only posts that haven't gone to Buffer (scheduled or failed) change; the rest are skipped and counted.

const EDITABLE = ["scheduled", "failed"] as const;

export async function POST(request: Request) {
  const parsed = parseBulkChange(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const body = parsed.body;
  const ids = body.action === "move" ? body.items.map((i) => i.id) : body.ids;
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: schema.posts.id })
      .from(schema.posts)
      .where(and(inArray(schema.posts.id, ids), inArray(schema.posts.status, [...EDITABLE])))
      .for("update");
    const ok = new Set(rows.map((r) => r.id));
    if (body.action === "remove") {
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
  return Response.json(result);
}
