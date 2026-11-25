import { inArray, like, or } from "drizzle-orm";
import { db, schema } from "@/db";

// Which stock results are already in the library: ?ids=pexels:123,pixabay:456,youtube:abcdefghijk
// A YouTube video counts as kept when any stretch of it is in the library.
export async function GET(request: Request) {
  const ids = (new URL(request.url).searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 200);
  const sourceIds = ids.map((s) => s.split(":")[1]).filter((s) => s && /^[\w-]+$/.test(s));
  if (!sourceIds.length) return Response.json([]);
  const rows = await db
    .select({ source: schema.clips.source, sourceId: schema.clips.sourceId })
    .from(schema.clips)
    .where(or(inArray(schema.clips.sourceId, sourceIds), ...sourceIds.map((id) => like(schema.clips.sourceId, `${id}@%`))));
  const kept = new Set(rows.map((r) => `${r.source}:${r.source === "youtube" ? r.sourceId?.split("@")[0] : r.sourceId}`));
  return Response.json(ids.filter((k) => kept.has(k)));
}
