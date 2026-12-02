import { and, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";

// Change many posts at once from the Posts page: give each a new time, or remove them.
// Only posts that haven't gone to Buffer (scheduled or failed) change; the rest are skipped and counted.
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("move"),
    items: z
      .array(z.object({ id: z.uuid(), scheduledAt: z.iso.datetime({ offset: true }) }))
      .min(1)
      .max(1000),
  }),
  z.object({ action: z.literal("remove"), ids: z.array(z.uuid()).min(1).max(1000) }),
]);

const EDITABLE = ["scheduled", "failed"] as const;

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That change isn't valid." }, { status: 400 });
  const body = parsed.data;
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
          .set({ scheduledAt: new Date(item.scheduledAt), status: "scheduled", error: null, bufferPostId: null })
          .where(and(inArray(schema.posts.id, [item.id]), inArray(schema.posts.status, [...EDITABLE])));
      }
    }
    return { changed: ok.size, skipped: new Set(ids).size - ok.size };
  });
  return Response.json(result);
}
