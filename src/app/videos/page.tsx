import { Suspense } from "react";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";
import { VideosView } from "@/components/videos/videos-view";

type Search = Promise<Record<string, string | string[] | undefined>>;

async function View({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);
  return <VideosView initialSong={one(sp.song)} initialKind={one(sp.kind)} />;
}

// Everything the band has made: batches of clips and lyric videos. ?song=<id> and ?kind=clips|lyric filter it.
export default function VideosPage({ searchParams }: { searchParams: Search }) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <View searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}
