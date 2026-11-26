import { SetupWizard } from "@/components/setup/setup-wizard";
import { Page } from "@/components/shell/page";

// The setup guide (opens by itself on the first run).
export default function SetupPage() {
  return (
    <Page>
      <SetupWizard />
    </Page>
  );
}
