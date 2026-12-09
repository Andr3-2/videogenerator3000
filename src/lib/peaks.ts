// A song's waveform for the timelines (timing editor, lyric video): its loudness, PEAKS_PER_SECOND values a second,
// 0-255. Worked out once on the server with ffmpeg and cached on disk, so the browser gets about 25 KB instead of
// downloading and decoding the whole audio file (a separated vocals WAV is 30 MB and more).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { dirs } from "@/lib/storage";

export const PEAKS_PER_SECOND = 100;
/** ffmpeg decodes to this rate: plenty for a picture of loudness, and quick. */
const SAMPLE_RATE = 8000;

export type Peaks = { perSecond: number; peaks: number[] };

/** The loudest sample of each slice, scaled so the song's loudest is 255. */
export function peaksFromPcm(pcm: Int16Array, sampleRate: number, perSecond = PEAKS_PER_SECOND): number[] {
  const per = Math.max(Math.round(sampleRate / perSecond), 1);
  const out = new Array<number>(Math.ceil(pcm.length / per)).fill(0);
  let max = 0;
  for (let b = 0; b < out.length; b++) {
    let m = 0;
    for (let i = b * per, end = Math.min(i + per, pcm.length); i < end; i++) {
      const v = Math.abs(pcm[i]);
      if (v > m) m = v;
    }
    out[b] = m;
    if (m > max) max = m;
  }
  return max ? out.map((m) => Math.round((m / max) * 255)) : out;
}

/** Mono 16-bit samples of the whole file, from ffmpeg. */
function decode(file: string): Promise<Int16Array> {
  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-"]);
    const chunks: Buffer[] = [];
    let err = "";
    ff.stdout.on("data", (d: Buffer) => chunks.push(d));
    ff.stderr.on("data", (d: Buffer) => (err += d));
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg couldn't read the audio: ${err.trim().split("\n").pop() ?? code}`));
      const buf = Buffer.concat(chunks);
      // A copy, aligned for Int16Array.
      resolve(new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.length & ~1))));
    });
  });
}

/** The file's waveform, from the cache when the file hasn't changed since (its path, size and date name the entry). */
export async function filePeaks(file: string): Promise<Peaks> {
  const { size, mtimeMs } = await stat(file);
  const key = createHash("sha1").update(`${file}|${size}|${mtimeMs}|${PEAKS_PER_SECOND}`).digest("hex");
  const cached = path.join(dirs.peaks, `${key}.json`);
  try {
    return JSON.parse(await readFile(cached, "utf8")) as Peaks;
  } catch {
    // not worked out yet
  }
  const peaks: Peaks = { perSecond: PEAKS_PER_SECOND, peaks: peaksFromPcm(await decode(file), SAMPLE_RATE) };
  await mkdir(dirs.peaks, { recursive: true });
  const part = `${cached}.${process.pid}.part`;
  await writeFile(part, JSON.stringify(peaks));
  await rename(part, cached);
  return peaks;
}
