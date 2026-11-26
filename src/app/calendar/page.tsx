import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarView } from "@/components/posting/calendar-view";
import { Page } from "@/components/shell/page";
import { PageSkeleton } from "@/components/ui/skeleton";

// The calendar starts on today's month, so it renders at request time (not prerendered at build).
async function Calendar() {
  await connection();
  return <CalendarView />;
}

// A month of scheduled and posted videos.
export default function CalendarPage() {
  return (
    <Page>
      <Suspense fallback={<PageSkeleton />}>
        <Calendar />
      </Suspense>
    </Page>
  );
}
