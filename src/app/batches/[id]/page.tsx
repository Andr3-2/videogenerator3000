import { Suspense } from "react";
import { BatchView } from "@/components/make/batch-view";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Batch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BatchView id={id} />;
}

// The results wall of a batch.
export default function BatchPage({ params }: PageProps<"/batches/[id]">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton tall />}>
        <Batch params={params} />
      </Suspense>
    </Page>
  );
}
