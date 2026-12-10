"use client";

import { Download, FolderOpen } from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CARD_GRID } from "@/components/ui/asset-card";
import type { MenuItem } from "@/components/ui/menu";
import { useVideoRows } from "@/components/videos/video-list";
import { VideoCard } from "@/components/videos/videos-view";
import { groupVideos, summarize, type VideoSummary } from "@/lib/video-groups";

/** The song's videos on its page, as the same cards as the Videos page (newest first), with a link to them there. */
export function SongVideos({ songId }: { songId: string }) {
  const rows = useVideoRows(`/api/songs/${songId}/videos`);
  // Nothing to show until the song has a video.
  if (!rows?.length) return null;
  const items = groupVideos(rows)
    .map(summarize)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Videos</CardTitle>
        <Link href={`/videos?song=${songId}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          Open in Videos
        </Link>
      </CardHeader>
      <CardContent>
        <ul className={CARD_GRID}>
          {items.map((s, i) => (
            <li key={s.key}>
              <VideoCard s={s} index={i} menu={menuFor(s)} inSong />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

// Posting and deleting several at once live on the Videos page; here a card opens or downloads.
function menuFor(s: VideoSummary): MenuItem[] {
  const batch = s.href.startsWith("/batches/");
  const items: MenuItem[] = [{ label: "Open", icon: FolderOpen, href: s.href }];
  if (s.ready > 0)
    items.push(
      batch
        ? { label: `Download ${s.ready} ready`, icon: Download, href: `/api/builds/${s.key}/download`, download: true }
        : { label: "Download", icon: Download, href: `/api/videos/${s.key}/file?download=1`, download: true },
    );
  return items;
}
