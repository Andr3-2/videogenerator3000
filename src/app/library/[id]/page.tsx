import { Suspense } from "react";
import { SourceView } from "@/components/library/source-view";

async function Source({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SourceView id={id} />;
}

// A source: a video cut into clips, with every clip it made.
export default function SourcePage({ params }: PageProps<"/library/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <Source params={params} />
    </Suspense>
  );
}
