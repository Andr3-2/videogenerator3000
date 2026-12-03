// Starting ffmpeg part-way into a video (worker/clips.ts). "-ss" before "-i" jumps to the keyframe before that time,
// which is fast, but some videos have almost no keyframes (GNOME screencasts have one, at the start): the jump then
// lands where nothing can be decoded and every frame fails. "-ss" after "-i" decodes from the start up to that time,
// slower but always right, so it's the retry when the jump fails.

export type SeekMode = "jump" | "decode";

/** `args` with the seek put in for `input`: before it (jump) or after it (decode). No seek at 0. */
export function withSeek(args: string[], input: string, atS: number, mode: SeekMode): string[] {
  const i = args.findIndex((a, k) => a === "-i" && args[k + 1] === input);
  if (i < 0) throw new Error(`${input} isn't an input of this command`);
  if (atS <= 0) return args;
  const seek = ["-ss", String(atS)];
  return mode === "jump" ? [...args.slice(0, i), ...seek, ...args.slice(i)] : [...args.slice(0, i + 2), ...seek, ...args.slice(i + 2)];
}

/** What went wrong, from ffmpeg's (or another tool's) error output: its last line that says something. */
export function toolError(stderr: string, cmd: string): string {
  const lines = stderr
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !/^Last message repeated \d+ times?$/i.test(l));
  const last = lines.pop();
  if (!last) return `${cmd} failed`;
  if (/Invalid data found when processing input/i.test(last)) return `${cmd} couldn't read this video (${last}).`;
  return last;
}
