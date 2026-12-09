import { redirect } from "next/navigation";
import { Suspense } from "react";

async function Redirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/make?song=${id}`);
  return null;
}

// The old address of Make a video: it's Generate clips now.
export default function MakeVideoPage({ params }: PageProps<"/songs/[id]/make">) {
  return (
    <Suspense>
      <Redirect params={params} />
    </Suspense>
  );
}
