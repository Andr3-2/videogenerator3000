import path from "node:path";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { and, desc, eq, ilike, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentBand } from "@/lib/current-band";
import { dirs, ensureDir } from "@/lib/storage";

const ALLOWED = new Set([".mp3", ".wav", ".flac", ".m4a"]);
const MAX_BYTES = 300 * 1024 * 1024;

// List the current band's songs, newest first. ?q= filters by title; ?archived=1 lists the archived songs instead.
export async function GET(request: Request) {
  const band = await currentBand();
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim();
  const archived = params.get("archived") === "1";
  const rows = await db
    .select({
      id: schema.songs.id,
      title: schema.songs.title,
      durationMs: schema.songs.durationMs,
      analysisStatus: schema.songs.analysisStatus,
      analysisProgress: schema.songs.analysisProgress,
      analysisStage: schema.songs.analysisStage,
      lastBuild: schema.songs.lastBuild,
      archivedAt: schema.songs.archivedAt,
      createdAt: schema.songs.createdAt,
    })
    .from(schema.songs)
    .where(
      and(
        eq(schema.songs.bandId, band.id),
        archived ? isNotNull(schema.songs.archivedAt) : isNull(schema.songs.archivedAt),
        q ? ilike(schema.songs.title, `%${q}%`) : undefined,
      ),
    )
    .orderBy(desc(schema.songs.createdAt));
  return Response.json(rows);
}

// Upload a song to the current band: multipart form with "file" and an optional "title".
export async function POST(request: Request) {
  const band = await currentBand();
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose an audio file." }, { status: 400 });
  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED.has(ext)) return Response.json({ error: "Use an MP3, WAV, FLAC or M4A file." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "The file is larger than 300 MB." }, { status: 400 });

  const id = randomUUID();
  const stored = path.join("songs", `${id}${ext}`);
  await ensureDir(dirs.songs);
  await writeFile(path.join(dirs.songs, `${id}${ext}`), Buffer.from(await file.arrayBuffer()));

  const title = String(form.get("title") || "").trim() || path.basename(file.name, ext);
  const [song] = await db.insert(schema.songs).values({ id, bandId: band.id, title, audioPath: stored }).returning();
  return Response.json(song, { status: 201 });
}
