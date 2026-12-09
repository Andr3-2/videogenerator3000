"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { VideoList, useVideoRows } from "@/components/videos/video-list";
import { groupVideos } from "@/lib/video-groups";

/** The song's videos on its page, with a link to all of them on the Videos page. */
export function SongVideos({ songId }: { songId: string }) {
  const rows = useVideoRows(`/api/songs/${songId}/videos`);
  // Nothing to show until the song has a video.
  if (!rows?.length) return null;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Videos</CardTitle>
        <Link href={`/videos?song=${songId}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          Open in Videos
        </Link>
      </CardHeader>
      <CardContent>
        <VideoList items={groupVideos(rows)} />
      </CardContent>
    </Card>
  );
}
