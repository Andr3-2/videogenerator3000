import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { captionStyleInput } from "@/lib/caption-schema";
import { withDefaults } from "@/lib/caption-settings";

export async function GET() {
  const rows = await db.select().from(schema.captionStyles).orderBy(asc(schema.captionStyles.name));
  return Response.json(rows.map((r) => ({ ...r, settings: withDefaults(r.settings) })));
}

// Create a style (also used for "Duplicate": the client sends a copy).
export async function POST(request: Request) {
  const parsed = captionStyleInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those style settings aren't valid." }, { status: 400 });
  const [row] = await db.insert(schema.captionStyles).values(parsed.data).returning();
  return Response.json(row, { status: 201 });
}
