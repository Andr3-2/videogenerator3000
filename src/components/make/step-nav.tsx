"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The buttons of a Generate step, at its top right (beside the search of a picker, else in the page header): Back,
 * what's still missing, and the step's main button (Next, or Render on the last step). Picking something never moves
 * on by itself.
 */
export function StepNav({
  onBack,
  backDisabled = false,
  hint,
  onNext,
  nextDisabled = false,
  children,
}: {
  onBack?: () => void;
  backDisabled?: boolean;
  /** Why the main button is greyed out. */
  hint?: string | null;
  onNext?: () => void;
  nextDisabled?: boolean;
  /** The main button instead of Next (Render). */
  children?: React.ReactNode;
}) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
      {onBack && (
        <Button variant="outline" onClick={onBack} disabled={backDisabled}>
          <ArrowLeft aria-hidden /> Back
        </Button>
      )}
      {children ?? (
        <Button onClick={onNext} disabled={nextDisabled}>
          Next <ArrowRight aria-hidden />
        </Button>
      )}
    </span>
  );
}
