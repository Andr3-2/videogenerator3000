import path from "node:path";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { FONT_TYPES, fontInfo } from "@/lib/fonts";
import { dirs, ensureDir } from "@/lib/storage";

const MAX_BYTES = 10 * 1024 * 1024;

// Presets first, then uploaded fonts by name.
export async function GET() {
  const rows = await db.select().from(schema.fonts).orderBy(desc(schema.fonts.isPreset), asc(schema.fonts.name));
  return Response.json(rows.map(fontInfo));
}

// Upload a font: multipart "file" (.ttf .otf .woff .woff2) and an optional "name".
export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a font file." }, { status: 400 });
  const ext = path.extname(file.name).toLowerCase();
  if (!FONT_TYPES[ext]) return Response.json({ error: "Use a TTF, OTF, WOFF or WOFF2 file." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "The font file is larger than 10 MB." }, { status: 400 });

  const name = (String(form.get("name") || "").trim() || path.basename(file.name, ext)).slice(0, 60);
  const existing = await db.query.fonts.findFirst({ where: eq(schema.fonts.name, name) });
  if (existing) return Response.json({ error: `There is already a font called "${name}".` }, { status: 409 });

  const id = randomUUID();
  await ensureDir(dirs.fonts);
  await writeFile(path.join(dirs.fonts, `${id}${ext}`), Buffer.from(await file.arrayBuffer()));
  // Each upload gets its own CSS family so it can never clash with a preset.
  const [row] = await db
    .insert(schema.fonts)
    .values({ id, name, family: `VG ${name}`, filePath: path.join("fonts", `${id}${ext}`), isPreset: false })
    .returning();
  return Response.json(fontInfo(row), { status: 201 });
}
