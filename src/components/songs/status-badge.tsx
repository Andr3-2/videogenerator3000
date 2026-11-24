import { Badge } from "@/components/ui/badge";

const LABELS = {
  uploaded: { text: "Needs lyrics", variant: "default" },
  transcribing: { text: "Transcribing…", variant: "info" },
  awaiting_review: { text: "Check the lyrics", variant: "warning" },
  analysing: { text: "Analysing…", variant: "info" },
  ready: { text: "Analysed", variant: "success" },
  failed: { text: "Failed", variant: "destructive" },
} as const;

export type AnalysisStatus = keyof typeof LABELS;

export function StatusBadge({ status }: { status: AnalysisStatus }) {
  const l = LABELS[status];
  return <Badge variant={l.variant}>{l.text}</Badge>;
}
