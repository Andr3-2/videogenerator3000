import { Suspense } from "react";
import { GenerateClips } from "@/components/make/generate-clips";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

type Search = Promise<Record<string, string | string[] | undefined>>;

async function View({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const song = typeof sp.song === "string" ? sp.song : null;
  // A new song: start its steps afresh.
  return <GenerateClips key={song ?? "pick"} songId={song} />;
}

// Generate clips: 1. a song, 2. the part, 3. caption styles, 4. the clips (one video or a batch, pace, footage). ?song=<id> starts at step 2.
export default function GenerateClipsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <View searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}
