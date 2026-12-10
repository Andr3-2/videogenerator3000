"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * An on/off switch for a mode or an option (Loop, Snap, Bold): a button that stays lit while it's on. Choosing
 * things (a mood, a platform, a filter) uses chips instead (FilterChip); several options of one setting, the
 * segmented control.
 */
export function Toggle({
  pressed,
  onPressedChange,
  children,
  title,
  label,
  className,
}: {
  pressed: boolean;
  onPressedChange: (on: boolean) => void;
  /** An icon and a word. */
  children: React.ReactNode;
  title?: string;
  /** For screen readers when the button shows only an icon. */
  label?: string;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={pressed}
      aria-label={label}
      title={title}
      onClick={() => onPressedChange(!pressed)}
      className={cn(pressed ? "border-primary bg-primary/10 font-medium text-foreground hover:bg-primary/15" : "text-muted-foreground", className)}
    >
      {children}
    </Button>
  );
}
