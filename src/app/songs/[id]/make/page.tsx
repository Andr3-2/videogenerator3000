import { Suspense } from "react";
import { MakeVideo } from "@/components/make/make-video";

async function Make({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MakeVideo songId={id} />;
}

export default function MakeVideoPage({ params }: PageProps<"/songs/[id]/make">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <Make params={params} />
    </Suspense>
  );
}
