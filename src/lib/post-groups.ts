// The Posts page's grouping: a group per batch (or single video), and in it a group per platform,
// so one batch's captions on one platform can be changed together.
import type { PlatformId } from "@/lib/platforms";
import { POST_PLATFORMS } from "@/lib/posting";

export type GroupablePost = {
  id: string;
  platform: PlatformId;
  status: string;
  buildId: string | null;
  mode: "single" | "batch" | null;
  songTitle: string | null;
};

export type PlatformGroup<P> = { platform: PlatformId; posts: P[] };
export type PostGroup<P> = { key: string; songTitle: string | null; mode: "single" | "batch" | null; platforms: PlatformGroup<P>[]; count: number };

/** Groups in the order their first post appears in `posts`; platforms in the usual order; posts keep their order. */
export function groupPosts<P extends GroupablePost>(posts: P[]): PostGroup<P>[] {
  const groups = new Map<string, { songTitle: string | null; mode: P["mode"]; byPlatform: Map<PlatformId, P[]>; count: number }>();
  for (const p of posts) {
    // Posts whose video was deleted have no batch: they share one group.
    const key = p.buildId ?? "none";
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { songTitle: p.songTitle, mode: p.mode, byPlatform: new Map(), count: 0 }));
    g.byPlatform.set(p.platform, [...(g.byPlatform.get(p.platform) ?? []), p]);
    g.count++;
  }
  return [...groups].map(([key, g]) => ({
    key,
    songTitle: g.songTitle,
    mode: g.mode,
    count: g.count,
    platforms: POST_PLATFORMS.filter((pl) => g.byPlatform.has(pl)).map((platform) => ({ platform, posts: g.byPlatform.get(platform)! })),
  }));
}

/** The caption the posts share, or null when they differ. */
export function sharedText(posts: { text: string | null }[]): string | null {
  const texts = new Set(posts.map((p) => p.text ?? ""));
  return texts.size === 1 ? [...texts][0] : null;
}
