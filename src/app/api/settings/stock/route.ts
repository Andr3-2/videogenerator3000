import { z } from "zod";
import { getSetting, maskKey, setSetting } from "@/lib/settings";
import { testKey } from "@/lib/stock";

// Which stock keys are set (masked). Keys never leave this PC's database in full.
export async function GET() {
  const [pexels, pixabay, youtube] = await Promise.all([getSetting("stock.pexelsKey"), getSetting("stock.pixabayKey"), getSetting("stock.youtubeKey")]);
  return Response.json({ pexels: maskKey(pexels), pixabay: maskKey(pixabay), youtube: maskKey(youtube) });
}

const Body = z.object({
  pexelsKey: z.string().trim().max(200).optional(),
  pixabayKey: z.string().trim().max(200).optional(),
  youtubeKey: z.string().trim().max(200).optional(),
});
const SETTING = { pexels: "stock.pexelsKey", pixabay: "stock.pixabayKey", youtube: "stock.youtubeKey" } as const;

// Save keys ("" removes one). Each new key is tested before it is saved.
export async function PUT(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Those keys aren't valid." }, { status: 400 });
  const results: Record<string, { ok: boolean; error?: string }> = {};
  for (const [source, value] of [
    ["pexels", parsed.data.pexelsKey],
    ["pixabay", parsed.data.pixabayKey],
    ["youtube", parsed.data.youtubeKey],
  ] as const) {
    if (value === undefined) continue;
    const key = SETTING[source];
    if (value === "") {
      await setSetting(key, null);
      results[source] = { ok: true };
      continue;
    }
    const test = await testKey(source, value);
    results[source] = test;
    if (test.ok) await setSetting(key, value);
  }
  return Response.json(results);
}
