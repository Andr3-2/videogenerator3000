import { Suspense } from "react";
import { LyricVideoMaker } from "@/components/make/lyric-video";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Maker({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <LyricVideoMaker initialSource={typeof sp.source === "string" ? sp.source : null} />;
}

// Make a lyric video: a library video behind a whole song. ?source=<clip id> starts with that video picked (from its Library page).
export default function LyricVideoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <Maker searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}
