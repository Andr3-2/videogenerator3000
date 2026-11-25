import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarView } from "@/components/posting/calendar-view";

// The calendar starts on today's month, so it renders at request time (not prerendered at build).
async function Calendar() {
  await connection();
  return <CalendarView />;
}

// A month of scheduled and posted videos.
export default function CalendarPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the calendar…</p>}>
      <Calendar />
    </Suspense>
  );
}
