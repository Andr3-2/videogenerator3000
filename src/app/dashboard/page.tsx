import { DashboardView } from "@/components/dashboard/dashboard-view";
import { Page } from "@/components/shell/page";

// Numbers per video and platform, from Buffer.
export default function DashboardPage() {
  return (
    <Page>
      <DashboardView />
    </Page>
  );
}
