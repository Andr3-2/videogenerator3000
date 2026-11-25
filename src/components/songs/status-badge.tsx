import { Badge } from "@/components/ui/badge";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";

const LABELS = {
  uploaded: { text: "Needs lyrics", variant: "default" },
  transcribing: { text: "Transcribing", variant: "info" },
  awaiting_review: { text: "Check the lyrics", variant: "warning" },
  analysing: { text: "Analysing", variant: "info" },
  ready: { text: "Ready", variant: "success" },
  failed: { text: "Failed", variant: "destructive" },
} as const;

export type AnalysisStatus = keyof typeof LABELS;

export const isBusy = (status: AnalysisStatus) => status === "transcribing" || status === "analysing";

export function StatusBadge({ status }: { status: AnalysisStatus }) {
  const l = LABELS[status];
  return (
    <Badge variant={l.variant} className="gap-1.5">
      {isBusy(status) && <Spinner className="size-3" aria-hidden />}
      {l.text}
    </Badge>
  );
}

/** The analyzer's progress for a song that is being transcribed or analysed. */
export function AnalysisProgress({ stage, progress, className }: { stage: string | null; progress: number; className?: string }) {
  return (
    <Progress value={progress * 100} className={className}>
      <ProgressLabel className="font-normal text-muted-foreground">{stage ?? "Working"}…</ProgressLabel>
      <ProgressValue />
    </Progress>
  );
}
