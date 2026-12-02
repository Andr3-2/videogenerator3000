import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Post not found." }, { status: 404 });

const Patch = z.object({
  // A new time for a scheduled or failed post (failed ones are scheduled again).
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  text: z.string().max(5000).optional(),
  title: z.string().trim().max(100).optional(),
});

export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That change isn't valid." }, { status: 400 });
  const post = await db.query.posts.findFirst({ where: eq(schema.posts.id, id) });
  if (!post) return notFound();
  if (post.status === "sending" || post.status === "sent") return Response.json({ error: "This post has already gone to Buffer." }, { status: 409 });
  const p = parsed.data;
  await db
    .update(schema.posts)
    .set({
      ...(p.scheduledAt && { scheduledAt: new Date(p.scheduledAt), status: "scheduled", error: null, bufferPostId: null, tries: 0, retryAfter: null }),
      ...(p.text !== undefined && { text: p.text }),
      ...(p.title !== undefined && { title: p.title }),
    })
    .where(eq(schema.posts.id, id));
  return Response.json({ ok: true });
}

// Remove a post that hasn't gone out (scheduled or failed). Sent posts stay: they're on the platform, with numbers.
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const post = await db.query.posts.findFirst({ where: eq(schema.posts.id, id), columns: { status: true } });
  if (!post) return notFound();
  if (post.status === "sending" || post.status === "sent") return Response.json({ error: "This post has already gone to Buffer; remove it there." }, { status: 409 });
  await db.delete(schema.posts).where(eq(schema.posts.id, id));
  return new Response(null, { status: 204 });
}
