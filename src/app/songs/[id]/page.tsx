import { Suspense } from "react";
import { SongEditor } from "@/components/songs/song-editor";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SongEditor id={id} />;
}

export default function SongPage({ params }: PageProps<"/songs/[id]">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <Editor params={params} />
      </Suspense>
    </Page>
  );
}
