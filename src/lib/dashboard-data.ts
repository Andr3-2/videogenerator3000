// What GET /api/dashboard answers (src/app/api/dashboard/route.ts), shared with the page that shows it
// (src/components/dashboard/dashboard-view.tsx), so the two can't disagree.
import type { PostMetrics } from "@/db/schema";
import type { SyncResult } from "@/lib/metrics";
import type { PlatformId } from "@/lib/platforms";

/** One posted video with its numbers. */
export type DashboardVideo = {
  videoId: string | null;
  title: string;
  songTitle: string | null;
  style: string | null;
  postedAt: string;
  syncing: boolean;
  /** Per platform: the numbers of all this video's posts there, summed, and each post (a video can be posted twice). */
  platforms: Partial<Record<PlatformId, { metrics: PostMetrics | null; posts: { metrics: PostMetrics | null; publicUrl: string | null; sentAt: string }[] }>>;
  audience: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};

/** A platform's card: posts in the period, its numbers (null when it doesn't report one), audience per week for 4 weeks. */
export type DashboardPlatform = { posts: number; metrics: Record<keyof PostMetrics, number | null>; weeks: number[] };

export type DashboardData = {
  period: string;
  lastSync: SyncResult | null;
  totals: {
    audience: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    audienceBy: Record<PlatformId, number | null>;
    videos: number;
    posts: number;
    platformsUsed: number;
  };
  platforms: Record<PlatformId, DashboardPlatform>;
  videos: DashboardVideo[];
};
