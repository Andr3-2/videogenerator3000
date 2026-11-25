import { Suspense } from "react";
import { LibraryView } from "@/components/library/library-view";

async function Library({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const tab = sp.tab === "stock" ? "stock" : "clips";
  const q = typeof sp.q === "string" ? sp.q : "";
  return <LibraryView initialTab={tab} initialQuery={q} />;
}

// ?tab=stock&q=dark opens the stock browser already searching (used by the "short on footage" warning).
export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the library…</p>}>
      <Library searchParams={searchParams} />
    </Suspense>
  );
}
