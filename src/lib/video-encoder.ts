// How videos are encoded (H.264): the final render (Remotion, worker/render.ts) uses the NVIDIA card (NVENC) when the
// worker has one, else the CPU (libx264). The worker checks once whether NVENC works (worker/encoder.ts) and falls back
// to the CPU if an encode on the card fails. VIDEO_ENCODER=cpu (or gpu) in .env forces one; the default is auto.
//
// Measured on the artist's RTX 3060 (Dec 2026):
// - Encoding alone, 15 s of 1080 x 1920: NVENC about 1.8x as fast as libx264 veryfast, but less efficient: for about
//   the same picture (SSIM 0.991 vs 0.995) ~60% bigger files at the settings below.
// - A whole 27 s render: 59 s instead of 65-72 s (Chrome drawing the frames takes most of the time), and a slightly
//   smaller file (Remotion's CPU encode at CRF 20 is larger than our NVENC settings).
// - Clip conversions and lyric-video backgrounds: no faster (decoding the 4K original and the crop/blur filters take
//   the time; decoding on the card didn't help either) and bigger files: they stay on the CPU, with h264Args("cpu").

export type VideoEncoder = "gpu" | "cpu";
export type EncoderSetting = VideoEncoder | "auto";

/** VIDEO_ENCODER from the environment: "gpu", "cpu" or (anything else) "auto". */
export function encoderSetting(value: string | undefined): EncoderSetting {
  const v = (value ?? "").trim().toLowerCase();
  return v === "gpu" || v === "cpu" ? v : "auto";
}

/** NVENC's constant-quality level for an x264 CRF: about the same picture, a somewhat bigger file. */
export const nvencCq = (crf: number) => crf + 7;

/** NVENC's quality options (its slowest, best preset; adaptive quantisation, lookahead and B-frames). */
export function nvencQuality(crf: number): string[] {
  return [
    "-preset", "p7", "-tune", "hq", "-rc", "vbr", "-cq", String(nvencCq(crf)), "-b:v", "0",
    "-spatial-aq", "1", "-temporal-aq", "1", "-rc-lookahead", "20", "-bf", "3", "-b_ref_mode", "middle",
  ];
}

/** ffmpeg's video encoder arguments for H.264 at about x264 CRF `crf`. */
export function h264Args(encoder: VideoEncoder, crf: number): string[] {
  return encoder === "gpu"
    ? ["-c:v", "h264_nvenc", ...nvencQuality(crf), "-pix_fmt", "yuv420p"]
    : ["-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf)];
}

type FfmpegOverride = (info: { type: "pre-stitcher" | "stitcher"; args: string[] }) => string[];

/**
 * Remotion's settings: on the CPU its own CRF; on the card its NVENC ("required", so it never quietly uses the CPU
 * instead) with our quality options added to its ffmpeg command (Remotion only offers a bitrate for NVENC, which
 * wastes bits on easy shots and starves busy ones).
 */
export function remotionEncoding(encoder: VideoEncoder, crf: number): { crf?: number; hardwareAcceleration: "disable" | "required"; ffmpegOverride?: FfmpegOverride } {
  if (encoder === "cpu") return { crf, hardwareAcceleration: "disable" };
  return { hardwareAcceleration: "required", ffmpegOverride: ({ args }) => withNvencQuality(args, crf) };
}

/** Remotion's ffmpeg arguments with NVENC's quality options right after its encoder (others are left alone). */
export function withNvencQuality(args: string[], crf: number): string[] {
  const at = args.findIndex((a, i) => a === "h264_nvenc" && (args[i - 1] === "-c:v" || args[i - 1] === "-vcodec"));
  if (at < 0) return args;
  // Drop a bitrate Remotion may have set: constant quality replaces it.
  const out = [...args.slice(0, at + 1), ...nvencQuality(crf), ...args.slice(at + 1)];
  const b = out.indexOf("-b:v", at + 1 + nvencQuality(crf).length);
  if (b >= 0) out.splice(b, 2);
  return out;
}
