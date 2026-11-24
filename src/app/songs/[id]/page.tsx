import { Suspense } from "react";
import { SongEditor } from "@/components/songs/song-editor";

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SongEditor id={id} />;
}

export default function SongPage({ params }: PageProps<"/songs/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading song…</p>}>
      <Editor params={params} />
    </Suspense>
  );
}
