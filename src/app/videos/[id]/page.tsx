import { Suspense } from "react";
import { VideoView } from "@/components/make/video-view";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function View({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VideoView id={id} />;
}

export default function VideoPage({ params }: PageProps<"/videos/[id]">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton tall />}>
        <View params={params} />
      </Suspense>
    </Page>
  );
}
