import { Suspense } from "react";
import { StyleDesigner } from "@/components/captions/style-designer";

async function Designer({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StyleDesigner id={id} />;
}

export default function CaptionStylePage({ params }: PageProps<"/captions/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading caption style…</p>}>
      <Designer params={params} />
    </Suspense>
  );
}
