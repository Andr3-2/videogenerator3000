// What POST /api/posts/bulk accepts (src/app/api/posts/bulk/route.ts): new times for many posts, or removing them.
import { z } from "zod";

/** New times must be at least this far ahead, so the worker doesn't count a post as missed or sent late. */
export const MIN_LEAD_MS = 60_000;

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("move"),
    items: z
      .array(z.object({ id: z.uuid(), scheduledAt: z.iso.datetime({ offset: true }) }))
      .min(1)
      .max(1000),
  }),
  z.object({ action: z.literal("remove"), ids: z.array(z.uuid()).min(1).max(1000) }),
  // One caption for all of them (and a YouTube title, which only YouTube posts take). Leave one out to keep it.
  z
    .object({
      action: z.literal("text"),
      ids: z.array(z.uuid()).min(1).max(1000),
      text: z.string().max(5000).optional(),
      title: z.string().trim().min(1).max(100).optional(),
    })
    .refine((b) => b.text !== undefined || b.title !== undefined),
]);
export type BulkChange = z.infer<typeof Body>;

/** The change, or the message for a 400. */
export function parseBulkChange(json: unknown, now = new Date()): { ok: true; body: BulkChange } | { ok: false; error: string } {
  const parsed = Body.safeParse(json);
  if (!parsed.success) return { ok: false, error: "That change isn't valid." };
  const body = parsed.data;
  if (body.action === "move") {
    const tooSoon = body.items.filter((i) => new Date(i.scheduledAt).getTime() < now.getTime() + MIN_LEAD_MS).length;
    if (tooSoon)
      return {
        ok: false,
        error: `${tooSoon === body.items.length ? (tooSoon === 1 ? "The new time is" : "All the new times are") : `${tooSoon} of the new times are`} in the past or less than a minute away. Pick times at least a minute from now.`,
      };
  }
  return { ok: true, body };
}
