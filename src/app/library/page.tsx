import { Suspense } from "react";
import { LibraryView } from "@/components/library/library-view";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

async function Library({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const tab = sp.tab === "stock" ? "stock" : "clips";
  const q = typeof sp.q === "string" ? sp.q : "";
  return <LibraryView initialTab={tab} initialQuery={q} />;
}

// ?tab=stock&q=dark opens the stock browser already searching (used by the "short on footage" warning).
export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton tall />}>
        <Library searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}
