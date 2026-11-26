"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { getServerThemeChoice, getThemeChoice, setTheme, subscribeTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

export function useThemeChoice() {
  return useSyncExternalStore(subscribeTheme, getThemeChoice, getServerThemeChoice);
}

/** Light / Dark / System. `compact` is one button that steps through them (the folded sidebar). */
export function ThemeSwitch({ compact = false, className }: { compact?: boolean; className?: string }) {
  const choice = useThemeChoice();
  if (compact) {
    const i = OPTIONS.findIndex((o) => o.value === choice);
    const { Icon, label } = OPTIONS[i];
    const next = OPTIONS[(i + 1) % OPTIONS.length];
    return (
      <button
        type="button"
        onClick={() => setTheme(next.value)}
        aria-label={`Theme: ${label}. Switch to ${next.label}`}
        title={`Theme: ${label}`}
        className={cn("grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground", className)}
      >
        <Icon className="size-[18px]" aria-hidden />
      </button>
    );
  }
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("grid grid-cols-3 rounded-md border bg-background p-0.5", className)}>
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={choice === value}
          onClick={() => setTheme(value)}
          className={cn(
            "flex h-8 items-center justify-center gap-1.5 rounded text-xs",
            choice === value ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden /> {label}
        </button>
      ))}
    </div>
  );
}
