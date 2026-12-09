// Clip jobs on the worker: download stock clips (YouTube with yt-dlp), convert any shape to 1080 x 1920,
// make thumbnails, and import new files from the watched folder.
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { CLIP_MAX_MS, ffmpegFilter, isVertical } from "../src/lib/clip-framing";
import { cutIntoClips } from "../src/lib/clip-cut";
import { looksLikeDiskFull } from "../src/lib/disk-space";
import { enqueueClip } from "../src/lib/queue";
import { toolError, withSeek } from "../src/lib/ffmpeg-seek";
import { errorMessage } from "../src/lib/utils";
import { WHOLE_MAX_S, downloadPercent, keepsWhole, savedPath } from "../src/lib/youtube-download";
import { DATA_DIR, dirs } from "../src/lib/storage";

const VIDEO_EXT = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);
const rel = (abs: string) => path.relative(DATA_DIR, abs);
const abs = (stored: string) => path.join(DATA_DIR, stored);

/** Thrown when a clip's download or conversion is paused or stopped from its page (or the clip deleted) while it runs. */
export class ClipStopped extends Error {}

export function run(
  cmd: string,
  args: string[],
  onLine?: (line: string) => void,
  onErrLine?: (line: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ClipStopped());
    // Its own process group on Linux, so stopping yt-dlp also stops the ffmpeg it started.
    const group = process.platform !== "win32";
    const child = spawn(cmd, args, { detached: group });
    let stopped = false;
    const stop = () => {
      stopped = true;
      const kill = (sig: NodeJS.Signals) => {
        try {
          if (group && child.pid) process.kill(-child.pid, sig);
          else child.kill(sig);
        } catch {
          // already gone
        }
      };
      kill("SIGINT"); // yt-dlp stops cleanly and keeps its .part file, so a paused download can carry on
      setTimeout(() => child.exitCode == null && kill("SIGKILL"), 5000).unref();
    };
    signal?.addEventListener("abort", stop, { once: true });
    child.on("close", () => signal?.removeEventListener("abort", stop));
    let out = "";
    let err = "";
    let buffer = "";
    child.stdout.on("data", (d: Buffer) => {
      out += d;
      if (!onLine) return;
      buffer += d.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(onLine);
    });
    child.stderr.on("data", (d: Buffer) => {
      err = (err + d).slice(-4000);
      if (onErrLine) d.toString().split(/[\r\n]+/).forEach(onErrLine);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (stopped) reject(new ClipStopped());
      else if (code === 0) resolve(out);
      else reject(new Error(toolError(err, cmd)));
    });
  });
}

/**
 * ffmpeg starting `atS` seconds into `input`: jumping there first, and if that fails (a video with too few keyframes,
 * like a screencast), decoding from the start instead (src/lib/ffmpeg-seek.ts).
 */
export async function runSeeking(args: string[], input: string, atS: number, onLine?: (line: string) => void, signal?: AbortSignal) {
  try {
    return await run("ffmpeg", withSeek(args, input, atS, "jump"), onLine, undefined, signal);
  } catch (err) {
    if (err instanceof ClipStopped || atS <= 0) throw err;
    console.log(`[clips] jumping to ${atS}s in ${path.basename(input)} failed (${errorMessage(err)}); decoding from the start`);
    return run("ffmpeg", withSeek(args, input, atS, "decode"), onLine, undefined, signal);
  }
}

async function probe(file: string) {
  const out = await run("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height:stream_tags=rotate:stream_side_data=rotation:format=duration",
    "-of", "json", file,
  ]);
  const data = JSON.parse(out);
  const s = data.streams?.[0];
  if (!s) throw new Error("This file has no video in it.");
  let { width, height } = s as { width: number; height: number };
  // Phone videos are often stored sideways with a rotation flag.
  const rotation = Math.abs(Number(s.tags?.rotate ?? s.side_data_list?.[0]?.rotation ?? 0));
  if (rotation === 90 || rotation === 270) [width, height] = [height, width];
  return { width, height, durationMs: Math.round(Number(data.format?.duration ?? 0) * 1000) };
}

async function download(url: string, to: string, onProgress: (p: number) => void, signal?: AbortSignal) {
  const res = await fetch(url, { headers: { "User-Agent": "VIDEO-GENERATOR-3000" }, signal }).catch((e) => {
    throw signal?.aborted ? new ClipStopped() : e;
  });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || 0;
  let done = 0;
  const body = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
  body.on("data", (chunk: Buffer) => {
    done += chunk.length;
    if (total) onProgress(done / total);
  });
  await pipeline(body, createWriteStream(to), { signal }).catch((e) => {
    throw signal?.aborted ? new ClipStopped() : e;
  });
}

const YTDLP = process.env.YTDLP_BIN ?? "yt-dlp";

/** Keep yt-dlp current: YouTube changes often and old versions stop working. Runs once when the worker starts. */
export async function updateYtDlp() {
  try {
    const out = await run(YTDLP, ["-U"]);
    console.log(`[yt-dlp] ${out.trim().split("\n").pop()}`);
  } catch (e) {
    console.warn(`[yt-dlp] couldn't update: ${e instanceof Error ? e.message : e}`);
  }
}

// Video track only, at most 1080 on the short side.
const YT_COMMON = [
  "--no-playlist", "--no-warnings",
  "--js-runtimes", "node", // the image has Node; yt-dlp needs a JS runtime for YouTube
  "-f", "bv*", "-S", "res:1080,vcodec:h264,ext:mp4",
];

function explainYtDlp(e: Error): never {
  if (e instanceof ClipStopped || looksLikeDiskFull(e)) throw e; // the job handles these itself
  const msg = e.message.replace(/^ERROR:\s*/, "").replace(/;?\s*please report this issue[\s\S]*$/i, "");
  if (/\b(video is private|video unavailable|has been removed|account .* terminated)\b/i.test(msg)) throw new Error("YouTube says this video is unavailable or private.");
  if (/\b(sign in to confirm your age|age-restricted|inappropriate for some users)\b/i.test(msg)) throw new Error("This video is age-restricted, so it can't be downloaded without signing in.");
  if (/\bsign in to confirm you.re not a bot\b/i.test(msg)) throw new Error("YouTube is asking this PC to prove it isn't a bot. Wait a while and press Try again.");
  if (/unable to (connect|download)|timed out|getaddrinfo|network/i.test(msg)) throw new Error("Couldn't reach YouTube. Check the internet connection and press Try again.");
  throw new Error(`yt-dlp: ${msg.slice(0, 300)}`);
}

/**
 * Download the chosen stretch of a YouTube video. Videos up to an hour come whole through yt-dlp's own downloader
 * (about 10x faster: YouTube throttles ffmpeg fetching a part over one connection) and the part is cut here; the
 * full download is deleted afterwards. A paused download carries on from its ".full.….part" file.
 */
async function downloadYouTube(
  url: string,
  startMs: number,
  endMs: number,
  base: string,
  exact: boolean,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
) {
  // A part ffmpeg left (the slower way, below) can't be carried on: start that one again.
  const dir = path.dirname(base);
  for (const f of await readdir(dir))
    if (f.startsWith(path.basename(base)) && f.endsWith(".part") && !f.includes(".full.")) await rm(path.join(dir, f), { force: true });

  const out = await run(
    YTDLP,
    [
      ...YT_COMMON,
      "--match-filter", `duration<=${WHOLE_MAX_S}`, // longer: nothing is downloaded, and only the part is fetched below
      "--progress", "--newline", // --print makes yt-dlp quiet; --progress keeps the progress lines
      "-o", `${base}.full.%(ext)s`, "--print", "after_move:filepath",
      url,
    ],
    (line) => {
      const p = downloadPercent(line);
      if (p != null) onProgress(p * 0.9);
    },
    undefined,
    signal,
  ).catch(explainYtDlp);
  const full = savedPath(out);
  if (!full) return downloadYouTubePart(url, startMs, endMs, base, exact, onProgress, signal);

  const { durationMs } = await probe(full);
  if (keepsWhole(startMs, endMs, durationMs)) {
    const target = `${base}${path.extname(full)}`;
    await rename(full, target);
    return target;
  }
  // Exact cuts re-encode the part; a source (cut into clips later, on its own timeline) is copied to save time.
  const target = exact ? `${base}.mp4` : `${base}${path.extname(full)}`;
  try {
    await run("ffmpeg", [
      "-y", "-v", "error", "-ss", String(startMs / 1000), "-i", full, "-t", String((endMs - startMs) / 1000), "-an",
      ...(exact ? ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"] : ["-c", "copy"]),
      target,
    ]);
  } finally {
    await rm(full, { force: true });
  }
  onProgress(1);
  return target;
}

/** Only the chosen stretch, fetched by ffmpeg through yt-dlp: slower, used for videos over an hour. */
async function downloadYouTubePart(
  url: string,
  startMs: number,
  endMs: number,
  base: string,
  exact: boolean,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
) {
  const lengthS = (endMs - startMs) / 1000;
  const out = await run(
    YTDLP,
    [
      ...YT_COMMON, "--no-progress",
      // Exact cuts re-encode the part; a source (cut into clips later, on its own timeline) skips that to save time.
      "--download-sections", `*${startMs / 1000}-${endMs / 1000}`, ...(exact ? ["--force-keyframes-at-cuts"] : []),
      // yt-dlp runs ffmpeg with "-loglevel quiet", which hides its "time=" lines; -progress writes them anyway.
      "--downloader-args", "ffmpeg:-progress pipe:2 -nostats",
      "-o", `${base}.%(ext)s`, "--print", "after_move:filepath",
      url,
    ],
    undefined,
    (line) => {
      // yt-dlp hands the stretch to ffmpeg, which reports "out_time=00:00:12.340000".
      const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) onProgress(Math.min((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / lengthS, 1));
    },
    signal,
  ).catch(explainYtDlp);
  const file = savedPath(out);
  if (!file) throw new Error("yt-dlp didn't say where it saved the clip.");
  return file;
}

/** `signal` pauses or stops the download step (worker/index.ts watches the clip for that). */
export async function processClip(clipId: string, onProgress: (p: number) => void, signal?: AbortSignal) {
  const clip = await db.query.clips.findFirst({ where: eq(schema.clips.id, clipId) });
  if (!clip) return;
  await mkdir(path.join(dirs.clips, "originals"), { recursive: true });

  // 1. Stock clips: download the original first (0-40% of the bar).
  let original = clip.originalPath ? abs(clip.originalPath) : null;
  if (!original && clip.source === "youtube") {
    if (!clip.downloadUrl || clip.sourceStartMs == null || clip.sourceEndMs == null) throw new Error("This clip has no video to download.");
    original = await downloadYouTube(
      clip.downloadUrl,
      clip.sourceStartMs,
      clip.sourceEndMs,
      path.join(dirs.clips, "originals", clip.id),
      !clip.isSource,
      (p) => onProgress(p * 0.4),
      signal,
    );
    await db.update(schema.clips).set({ originalPath: rel(original) }).where(eq(schema.clips.id, clip.id));
  }
  if (!original) {
    if (!clip.downloadUrl) throw new Error("This clip has no file to process.");
    const ext = path.extname(new URL(clip.downloadUrl).pathname).toLowerCase() || ".mp4";
    original = path.join(dirs.clips, "originals", `${clip.id}${ext}`);
    await download(clip.downloadUrl, `${original}.part`, (p) => onProgress(p * 0.4), signal);
    await rename(`${original}.part`, original);
    await db.update(schema.clips).set({ originalPath: rel(original) }).where(eq(schema.clips.id, clip.id));
  }
  const convertFrom = clip.originalPath ? 0 : 0.4;

  // 2. Probe, and choose the framing on first import. A clip cut from a longer original uses only its part.
  const info = await probe(original);

  // A source isn't converted: it gets a thumbnail, then the worker cuts it into clips if asked to.
  if (clip.isSource && !clip.filePath) {
    const at = String(Math.min(1, info.durationMs / 2000));
    await runSeeking(["-y", "-v", "error", "-i", original, "-frames:v", "1", "-filter_complex", `${ffmpegFilter(clip)};[v]scale=360:-2[t]`, "-map", "[t]", "-q:v", "4", path.join(dirs.clips, `${clip.id}.jpg`)], original, Number(at));
    await runSeeking(["-y", "-v", "error", "-i", original, "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "4", path.join(dirs.clips, `${clip.id}.orig.jpg`)], original, Number(at));
    const [done] = await db
      .update(schema.clips)
      .set({
        thumbnailPath: rel(path.join(dirs.clips, `${clip.id}.jpg`)),
        originalDurationMs: info.durationMs,
        durationMs: info.durationMs,
        originalWidth: info.width,
        originalHeight: info.height,
        fit: clip.originalWidth ? clip.fit : isVertical(info.width, info.height) ? "crop" : clip.fit,
        status: "done",
        progress: 1,
        error: null,
      })
      .where(and(eq(schema.clips.id, clip.id), eq(schema.clips.status, "running")))
      .returning();
    if (done?.pendingCut) await cutIntoClips(done, done.pendingCut.startMs, done.pendingCut.endMs, done.pendingCut.pieceMs);
    return;
  }
  const cutStart = clip.cutStartMs ?? 0;
  const cutEnd = Math.min(clip.cutEndMs ?? info.durationMs, info.durationMs);
  const durationMs = Math.min(cutEnd - cutStart, CLIP_MAX_MS);
  if (durationMs < 500) throw new Error("This clip is too short to use.");
  const fit = clip.originalWidth ? clip.fit : isVertical(info.width, info.height) ? "crop" : clip.fit;

  // 3. Convert to 1080 x 1920, 30 fps, no sound, a keyframe every second for quick seeking.
  const out = path.join(dirs.clips, `${clip.id}.mp4`);
  await runSeeking(
    [
      "-y", "-v", "error", "-progress", "pipe:1", "-nostats",
      "-i", original, "-t", String(durationMs / 1000),
      "-filter_complex", ffmpegFilter({ ...clip, fit }), "-map", "[v]", "-an",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-g", "30", "-movflags", "+faststart",
      `${out}.part.mp4`,
    ],
    original,
    cutStart / 1000,
    (line) => {
      const m = line.match(/^out_time_us=(\d+)/);
      if (m) onProgress(convertFrom + (1 - convertFrom) * 0.95 * Math.min(Number(m[1]) / 1000 / durationMs, 1));
    },
    signal,
  );
  await rename(`${out}.part.mp4`, out);

  // 4. Thumbnails: the processed clip (library cards) and the original (framing editor).
  const thumb = path.join(dirs.clips, `${clip.id}.jpg`);
  const at = String(Math.min(1, durationMs / 2000));
  await run("ffmpeg", ["-y", "-v", "error", "-ss", at, "-i", out, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", thumb]);
  await runSeeking(["-y", "-v", "error", "-i", original, "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "4", path.join(dirs.clips, `${clip.id}.orig.jpg`)], original, cutStart / 1000 + Number(at));

  await db
    .update(schema.clips)
    .set({
      filePath: rel(out),
      thumbnailPath: rel(thumb),
      durationMs,
      originalDurationMs: info.durationMs,
      originalWidth: info.width,
      originalHeight: info.height,
      fit,
      status: "done",
      progress: 1,
      error: null,
    })
    // Not if it was paused or stopped meanwhile: it stays that way (Resume / Try again reuse the original).
    .where(and(eq(schema.clips.id, clip.id), eq(schema.clips.status, "running")));
}

// ---------- Watched folder ----------

const WATCH_DIR = process.env.WATCH_DIR_IN_CONTAINER ?? "/watch";

async function listVideos(dir: string, depth = 0): Promise<string[]> {
  if (depth > 2) return [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return []; // no watched folder mounted
  }
  const out: string[] = [];
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listVideos(full, depth + 1)));
    else if (VIDEO_EXT.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
  return out;
}

/** Import video files that appeared in the watched folder since the last scan. Originals are copied, never moved. */
export async function scanWatchedFolder() {
  const files = await listVideos(WATCH_DIR);
  let added = 0;
  for (const file of files) {
    const st = await stat(file);
    if (Date.now() - st.mtimeMs < 10_000) continue; // still being copied in
    const key = `${path.relative(WATCH_DIR, file)}|${st.size}|${Math.round(st.mtimeMs)}`;
    const [row] = await db
      .insert(schema.clips)
      // A source, like an upload: its page is where clips are cut from it.
      .values({ source: "watched", sourceId: key, name: path.basename(file), isSource: true, status: "queued" })
      .onConflictDoNothing()
      .returning();
    if (!row) continue; // already imported
    const original = path.join(dirs.clips, "originals", `${row.id}${path.extname(file).toLowerCase()}`);
    await mkdir(path.dirname(original), { recursive: true });
    await copyFile(file, original);
    await db.update(schema.clips).set({ originalPath: rel(original) }).where(eq(schema.clips.id, row.id));
    await enqueueClip({ clipId: row.id });
    added++;
  }
  if (added) console.log(`[watch] imported ${added} new clip${added === 1 ? "" : "s"}`);
}
