import { Suspense } from "react";
import { MakeVideo } from "@/components/make/make-video";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Make({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MakeVideo songId={id} />;
}

export default function MakeVideoPage({ params }: PageProps<"/songs/[id]/make">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <Make params={params} />
      </Suspense>
    </Page>
  );
}
