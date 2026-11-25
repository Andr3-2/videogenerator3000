import { Suspense } from "react";
import { BatchView } from "@/components/make/batch-view";

async function Batch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BatchView id={id} />;
}

// The results wall of a batch.
export default function BatchPage({ params }: PageProps<"/batches/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the batch…</p>}>
      <Batch params={params} />
    </Suspense>
  );
}
