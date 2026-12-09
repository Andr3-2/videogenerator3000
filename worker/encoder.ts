// Which encoder the worker uses (src/lib/video-encoder.ts): checked once, by encoding a few frames with NVENC.
import { spawn } from "node:child_process";
import { encoderSetting, type VideoEncoder } from "../src/lib/video-encoder";

let checked: Promise<VideoEncoder> | null = null;
/** After NVENC failed on a real job, the rest of this worker's life uses the CPU (the card may be gone or busy). */
let gpuFailed = false;

/** True when ffmpeg can encode a tiny clip with NVENC (the worker has the card and its video driver). */
function nvencWorks(): Promise<boolean> {
  return new Promise((resolve) => {
    const ff = spawn("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=256x256:d=0.2", "-c:v", "h264_nvenc", "-f", "null", "-"]);
    let err = "";
    ff.stderr.on("data", (d: Buffer) => (err += d));
    ff.on("error", () => resolve(false));
    ff.on("close", (code) => {
      if (code !== 0) console.log(`NVENC isn't available (${err.trim().split("\n").pop() ?? code}): videos are encoded on the CPU.`);
      resolve(code === 0);
    });
  });
}

/** The encoder to use now: VIDEO_ENCODER if set, else the card when NVENC works. */
export function videoEncoder(): Promise<VideoEncoder> {
  checked ??= (async () => {
    const setting = encoderSetting(process.env.VIDEO_ENCODER);
    if (setting === "cpu") return "cpu";
    const works = await nvencWorks();
    if (!works && setting === "gpu") console.log("VIDEO_ENCODER=gpu, but NVENC doesn't work here: using the CPU.");
    if (works) console.log("Encoding videos on the NVIDIA card (NVENC).");
    return works ? "gpu" : "cpu";
  })();
  return checked.then((e) => (gpuFailed ? "cpu" : e));
}

/**
 * Run an encode with the current encoder; if it fails on the card for any reason other than being stopped, run it
 * again on the CPU (and keep to the CPU from then on), so a card problem never fails a job.
 */
export async function withEncoder<T>(job: (encoder: VideoEncoder) => Promise<T>, stopped: (err: unknown) => boolean): Promise<T> {
  const encoder = await videoEncoder();
  try {
    return await job(encoder);
  } catch (err) {
    if (encoder !== "gpu" || stopped(err)) throw err;
    gpuFailed = true;
    console.log(`Encoding on the card failed (${err instanceof Error ? err.message.split("\n")[0] : err}); trying again on the CPU, and using the CPU from now on.`);
    return job("cpu");
  }
}
