"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

// shadcn/ui-style Progress with ProgressLabel and ProgressValue, without the Base UI dependency.
const ProgressContext = React.createContext<{ value: number; labelId: string }>({ value: 0, labelId: "" });

export function Progress({ value, className, children, ...props }: React.ComponentProps<"div"> & { value: number }) {
  const labelId = React.useId();
  const v = Math.min(Math.max(value, 0), 100);
  return (
    <ProgressContext.Provider value={{ value: v, labelId }}>
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5", className)} {...props}>
        {children}
        <div
          role="progressbar"
          aria-labelledby={labelId}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(v)}
          className="relative h-2 w-full basis-full overflow-hidden rounded-full bg-secondary"
        >
          <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${v}%` }} />
        </div>
      </div>
    </ProgressContext.Provider>
  );
}

export function ProgressLabel({ className, ...props }: React.ComponentProps<"span">) {
  const { labelId } = React.useContext(ProgressContext);
  return <span id={labelId} className={cn("text-sm font-medium", className)} {...props} />;
}

export function ProgressValue({ className, ...props }: React.ComponentProps<"span">) {
  const { value } = React.useContext(ProgressContext);
  return (
    <span className={cn("ml-auto text-sm tabular-nums text-muted-foreground", className)} {...props}>
      {Math.round(value)}%
    </span>
  );
}
