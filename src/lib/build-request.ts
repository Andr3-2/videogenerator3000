import { z } from "zod";
import { BATCH_SIZES } from "@/lib/batch";

// What POST /api/builds accepts. Lenient where the browser can't help it: times are rounded to whole milliseconds and
// the overlay warnings are cut to the first 50 (one is written per word under an app button per platform, so a long
// part easily has more; the video page shows six), instead of refusing the whole build.
const ms = z.number().min(0).transform(Math.round);
const warnings = z
  .array(z.string())
  .max(5000)
  .transform((list) => list.slice(0, 50).map((w) => w.slice(0, 300)));

const Cut = z.object({ clipId: z.uuid(), fromMs: ms, toMs: ms, clipOffsetMs: ms });
export type BuildCut = z.infer<typeof Cut>;
const Common = {
  songId: z.uuid(),
  partId: z.uuid().nullable().default(null),
  startMs: ms,
  endMs: ms,
  moodIds: z.array(z.uuid()).max(50).default([]),
  pacing: z.enum(["steady", "smart", "energy"]).default("smart"),
};
export const BuildRequest = z.discriminatedUnion("mode", [
  z.object({
    ...Common,
    mode: z.literal("single"),
    singleMode: z.enum(["auto", "step"]),
    captionStyleId: z.uuid(),
    overlayWarnings: warnings.default([]),
    // The plan the preview showed (from /api/builds/plan); planned again here if missing.
    cuts: z.array(Cut).max(500).optional(),
  }),
  z.object({
    ...Common,
    mode: z.literal("batch"),
    batchSize: z.union(BATCH_SIZES.map((n) => z.literal(n)) as [z.ZodLiteral<5>, z.ZodLiteral<10>, z.ZodLiteral<15>, z.ZodLiteral<20>]),
    captionStyleIds: z.array(z.uuid()).min(1).max(20),
    // Several saved parts: the videos take them in turn. Without it, the batch uses startMs-endMs.
    parts: z
      .array(z.object({ partId: z.uuid().nullable().default(null), startMs: ms, endMs: ms }))
      .min(1)
      .max(20)
      .optional(),
    // Measured in the browser for each part and style (it needs the fonts): "<part index>:<style id>" → warnings.
    overlayWarnings: z.record(z.string(), warnings).default({}),
  }),
]);

/** Read a build request (an old client without `mode` means a single video), or say which field was wrong. */
export function parseBuildRequest(raw: unknown): { ok: true; value: z.infer<typeof BuildRequest> } | { ok: false; error: string; issues: string } {
  const input = raw && typeof raw === "object" && !("mode" in raw) ? { ...raw, mode: "single" } : raw;
  const parsed = BuildRequest.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const first = parsed.error.issues[0];
  const field = first?.path.length ? first.path.join(".") : null;
  return {
    ok: false,
    error: field ? `Those build settings aren't valid (${field}).` : "Those build settings aren't valid.",
    issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(body)"}: ${i.message}`).join("; "),
  };
}
