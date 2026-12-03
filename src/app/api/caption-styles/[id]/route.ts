import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { captionStyleInput } from "@/lib/caption-schema";
import { withDefaults } from "@/lib/caption-settings";
import { isUuid } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Caption style not found." }, { status: 404 });

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const row = await db.query.captionStyles.findFirst({ where: eq(schema.captionStyles.id, id) });
  if (!row) return notFound();
  return Response.json({ ...row, settings: withDefaults(row.settings) });
}

export async function PUT(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = captionStyleInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those style settings aren't valid." }, { status: 400 });
  const [row] = await db.update(schema.captionStyles).set({ ...parsed.data, starter: false }).where(eq(schema.captionStyles.id, id)).returning();
  if (!row) return notFound();
  return Response.json(row);
}

// Rename only: leaves the style's settings as they are saved (unsaved designer changes stay unsaved).
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const parsed = captionStyleInput.pick({ name: true }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the style a name." }, { status: 400 });
  const [row] = await db.update(schema.captionStyles).set({ name: parsed.data.name, starter: false }).where(eq(schema.captionStyles.id, id)).returning();
  if (!row) return notFound();
  return Response.json({ id: row.id, name: row.name });
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  await db.delete(schema.captionStyles).where(eq(schema.captionStyles.id, id));
  return new Response(null, { status: 204 });
}
