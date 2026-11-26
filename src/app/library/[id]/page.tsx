import { Suspense } from "react";
import { SourceView } from "@/components/library/source-view";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Source({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SourceView id={id} />;
}

// A source: a video cut into clips, with every clip it made.
export default function SourcePage({ params }: PageProps<"/library/[id]">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton tall />}>
        <Source params={params} />
      </Suspense>
    </Page>
  );
}
