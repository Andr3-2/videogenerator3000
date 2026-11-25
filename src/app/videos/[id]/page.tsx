import { Suspense } from "react";
import { VideoView } from "@/components/make/video-view";

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VideoView id={id} />;
}

export default function VideoPage({ params }: PageProps<"/videos/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <View params={params} />
    </Suspense>
  );
}
