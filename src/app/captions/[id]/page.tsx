import { Suspense } from "react";
import { StyleDesigner } from "@/components/captions/style-designer";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Designer({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StyleDesigner id={id} />;
}

export default function CaptionStylePage({ params }: PageProps<"/captions/[id]">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <Designer params={params} />
      </Suspense>
    </Page>
  );
}
